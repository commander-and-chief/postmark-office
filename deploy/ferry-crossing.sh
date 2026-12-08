#!/bin/sh
# ferry-crossing.sh — the crossing, run by deploy/postmark-ferry.service at the two published crossings (POS-1320).
#
# ── THE TOWN LOCK IS HELD TO MOVE THE SHARED CLONE, NEVER ACROSS A WHOLE-LEDGER VERIFY (POS-1320) ──
# POS-1166's ask, Wright, 21 November 2026: "A resident's write never waits on a whole-ledger verify." Its repair moved the keep
# tick's checks off town.lock and left the ferry behind: the unit ran its whole chain under one `flock -w 300 town.lock`, and
# measured on the box (Jetto, 2026-12-08 02:18Z, ten crossings 3–8 December) it held the lock 231–354 s, 75–86% of it in the two
# whole-ledger verifies, while every resident write waits 30 s for that lock. Wright's ruling, on Darko's word of 7 December:
# "at the two daily crossings the ferry checks the whole stamp record on a snapshot with the town's lock released, and lands only
# on a record that has not moved, the shape POS-1166 used for the keeping tick." So the crossing is now three kinds of step:
#
#   · UNDER THE LOCK, SHORT (the delivery): the reset/clean pair, the town-log drain, the ferry itself, each committing and
#     pushing as before; then the view the plan will verify is recorded: HEAD, and whether anything tracked or staged differs.
#   · OFF THE LOCK (the plan): a snapshot clone of exactly that commit, in SNAP, never the shared clone. The ingest (store mode,
#     its own lock and clone), the mint (the store's --prepare, or the town's --append), the verify, the ballot plan (each stake
#     judged, signed, receipted and verified there; tools/ballot-pass-run.mjs --plan) and the strict verify over what it wrote
#     all run THERE. Nothing in progress is ever in the shared clone, and another writer takes the lock meanwhile.
#   · UNDER THE LOCK, SHORT (the landing): only onto the unchanged view (the same clean HEAD), the snapshot's exact verified bytes
#     land: the mint (the store's --land behind its chain-head fence, or the commit and push), then each planned ballot behind its
#     own fences (--land). A moved view lands nothing: the mint is the keep tick's to pay from the new head within a quarter hour,
#     and the ballots are read again at the next crossing. A signed line is never moved onto another tail. Then, each under its
#     own short hold, a deferred ballot round (a second ballot on a topic, planned after the first landed), the quests and the
#     seal, as before.
#
# This is the tick's protocol (deploy/office-keep.sh § THE TOWN LOCK IS HELD TO MOVE OR READ THE SHARED CLONE), not its driver:
# the same view, the same snapshot, the same store --prepare/--land. The whole view, not the ledger alone, because the verifier
# reads the whole town view (signatures, the witnessed mail, the keys, the ballots and pots). What lands is a commit, so an
# untracked file is in no commit, is never read by the snapshot, and neither blocks the plan nor is touched by it.
#
# THE VERIFIER ON THE SNAPSHOT IS THE OFFICE'S PINNED COPY, RUN DIRECTLY (as the tick's is): the town-tool sandbox serves only its
# own clone (tools/town-tool-sandbox.mjs § THE EXCHANGE), so it cannot read a snapshot. src/town-tool.mjs checks the snapshot's
# copy and closure against src/town-pins/PINS.json and runs the office's pinned copy: a mismatch runs nothing and exits 3.
#
# WHOLE OR NOTHING (POS-295) holds per hold: each hold that writes the shared clone arms its own undo, which runs inside that same
# hold, so a refused step's rows are put back before the lock is let go, and committed work, pushed or not, stays. Off the lock
# nothing is ever written to the shared clone, so a refusal there needs no undo of it; the snapshot is discarded on every exit.
#
# THE WITNESS RECORD (POS-907) rides the EXIT trap as before, and publishes under the lock, so the settlement's publisher and this
# one never write the clone at once. It reads only committed work.
#
# Every hold prints one line, `[ferry] town lock held <ms> ms (<hold>)`, measured on the kernel's monotonic clock: the week's
# witness (no 30-second lock refusal in the crossing minutes) reads these beside the doors' refusals.
#
# The unit's environment (/etc/postmark-office.env, the credential, the sandbox) is unchanged; see deploy/postmark-ferry.service.

OFFICE=/srv/postmark-office
LOCK="${TOWN_LOCK:-/srv/postmark-office/town.lock}"
LEDGER=WHITE_PAGES/stamp-ledger.md
SNAP="$(mktemp -d /tmp/postmark-ferry.XXXXXX)" || { echo "[ferry] no scratch directory for the crossing's snapshot: nothing ran" >&2; exit 1; }
WORK="$SNAP/work"
MINT_PLAN="$SNAP/mint-plan.json"
ROUNDS_MAX=4

wreport="$SNAP/witness-ferry-report.json"; : > "$wreport"
wattempt="ferry-$INVOCATION_ID"
[ -n "$INVOCATION_ID" ] || wattempt="ferry-$(date -u -Iseconds)"
# The stage a refusal stopped at, kept in a file: the holds are subshells, and the witness reads it at the end.
stage() { echo "$1" > "$SNAP/stage"; }
stage start

# The instrument for hold durations (office-keep.sh § keep_now_ms): the kernel's monotonic uptime in ms, or x when unreadable.
ferry_now_ms() {
  if read -r fn_up _ </proc/uptime 2>/dev/null; then
    case "$fn_up" in
      *[!0-9.]*|.*|*.|*.*.*) ;;
      [0-9]*.[0-9][0-9]*)
        fn_int="${fn_up%%.*}"; fn_frac="${fn_up#*.}"
        fn_frac="${fn_frac%"${fn_frac#??}"}"
        fn_frac="${fn_frac#0}"; fn_frac="${fn_frac:-0}"
        echo "$(( (fn_int * 100 + fn_frac) * 10 ))"; return 0 ;;
    esac
  fi
  echo x
}
ferry_held() {
  fh_now="$(ferry_now_ms)"
  case "$fh_now$2" in *[!0-9]*) echo "[ferry] town lock held ? ms ($1)" >&2 ;; *) echo "[ferry] town lock held $((fh_now - $2)) ms ($1)" >&2 ;; esac
}

witness_ready() {
  if [ -z "$WITNESS_KEY" ] || [ -z "$WITNESS_OWED" ]; then
    echo "[witness] not configured (WITNESS_KEY, WITNESS_OWED): this crossing owes no record" >&2; return 1; fi
  if [ ! -f "$TOWN_CLONE/tools/witness-chain.mjs" ]; then
    echo "[witness] the town clone has no tools/witness-chain.mjs yet: no record" >&2; return 1; fi
}
witness() {
  witness_ready 2>/dev/null || return 0
  wstage="$(cat "$SNAP/stage" 2>/dev/null)"; wstage="${wstage:-unknown}"
  wstop="$SNAP/witness-pin-stop"; : > "$wstop"
  /usr/bin/node /srv/postmark-office/src/town-tool.mjs run witness-chain.mjs --clone "$TOWN_CLONE" --stop-file "$wstop" -- owe-mail --repo "$TOWN_CLONE" --owed "$WITNESS_OWED" \
      --attempt "$wattempt" --exit "$1" --stage "$wstage" --ferry-report "$wreport" \
    || { if [ -s "$wstop" ]; then wwhy="town-pin-mismatch: $(cat "$wstop")"; else wwhy="owe-mail failed after stage $wstage, exit $1"; fi
         echo "[witness] the outcome of this crossing could not be composed ($wwhy): it is owed as incomplete" >&2
         /usr/bin/node /srv/postmark-office/src/town-tool.mjs run witness-chain.mjs --clone "$TOWN_CLONE" -- owe-incomplete --owed "$WITNESS_OWED" --kind mail-crossing \
             --attempt "$wattempt" --why "$wwhy" \
           || echo "[witness] not even that: the open entry stands, and the next publisher records it" >&2; }
  : > "$wstop"
  /usr/bin/node /srv/postmark-office/src/town-tool.mjs run witness-chain.mjs --clone "$TOWN_CLONE" --stop-file "$wstop" -- publish --repo "$TOWN_CLONE" --owed "$WITNESS_OWED" --key "$WITNESS_KEY" \
    || { if [ -s "$wstop" ]; then echo "[witness] the record is owed, not published (town-pin-mismatch: $(cat "$wstop")): the first publish after the re-pin pays it" >&2
         else echo "[witness] the record is owed, not published: the next crossing or settlement pays it" >&2; fi; }
}

# The undo every writing hold arms for itself (POS-295), exactly the reset/clean pair the delivery opens with, run inside that hold.
hold_undo() {
  hu_rc=$?
  [ "$hu_rc" -eq 0 ] || {
    git -C "$TOWN_CLONE" reset --hard -q HEAD
    git -C "$TOWN_CLONE" clean -fdxq -- WHITE_PAGES TOWN_BULLETIN
    echo "[ferry] a gate refused (exit $hu_rc): the town clone is back at its last commit, and the refused step re-runs at the next crossing" >&2; }
  ferry_held "$HOLD" "$held_from"
}

# The crossing's end: the witness under the lock (it writes the clone), then the snapshot goes, whatever happened.
finish() {
  fin_rc=$?
  # a refusal inside a hold has said what its undo did; one off the lock wrote nothing to the shared clone, and says so
  [ "$fin_rc" -eq 0 ] || echo "[ferry] the crossing stopped (exit $fin_rc) at stage $(cat "$SNAP/stage" 2>/dev/null): the town clone holds only what landed under the lock, and the rest re-runs at the next crossing" >&2
  ( flock -w 300 9 || { echo "[witness] the town lock was not free within 300 s: the record of this crossing stays owed" >&2; exit 0; }
    witness "$fin_rc" ) 9>"$LOCK"
  case "$SNAP" in /tmp/postmark-ferry.?*) rm -rf -- "$SNAP" ;; esac
  exit "$fin_rc"
}
trap finish EXIT; trap "exit 143" TERM; trap "exit 130" INT; trap "exit 129" HUP

# The shared clone's view, one line: "<head> clean|dirty". Dirty is anything tracked or staged that differs from HEAD. Exit 1 when
# a read fails, which no caller ever takes for clean.
view() {
  v_head="$(git -C "$TOWN_CLONE" rev-parse HEAD 2>/dev/null)" || return 1
  v_dirty="$(git -C "$TOWN_CLONE" --no-optional-locks status --porcelain --untracked-files=no 2>/dev/null)" || return 1
  if [ -z "$v_dirty" ]; then printf '%s clean\n' "$v_head"; else printf '%s dirty\n' "$v_head"; fi
}

# The whole-ledger check, on the snapshot, off the lock: the owed-tolerant one after a skipped store mint (POS-341), else the plain.
verify_snapshot() {
  if [ -e "$SNAP/owed" ]; then (cd "$WORK" && /usr/bin/node /srv/postmark-office/tools/stamp-verify-owed.mjs --repo "$WORK")
  else (cd "$WORK" && /usr/bin/node /srv/postmark-office/src/town-tool.mjs run stamp-verify.mjs --clone "$WORK" --); fi
}

# A snapshot clone of exactly <head>, in WORK (the plan's own; its objects are the shared clone's, and a commit never changes).
snapshot_at() {
  case "$WORK" in "$SNAP"/?*) rm -rf -- "$WORK" ;; esac
  git clone --local --no-checkout --quiet "$TOWN_CLONE" "$WORK" && git -C "$WORK" checkout --quiet -B main "$1"
}

# ── the delivery, under the lock ─────────────────────────────────────────────
if witness_ready; then
  ( flock -w 300 9 || exit 0
    /usr/bin/node /srv/postmark-office/src/town-tool.mjs run witness-chain.mjs --clone "$TOWN_CLONE" -- owe-open --owed "$WITNESS_OWED" --kind mail-crossing --attempt "$wattempt" \
      || echo "[witness] this crossing could not be opened: its outcome is still owed when it decides" >&2 ) 9>"$LOCK"
fi
(
  flock -w 300 9 || { rc=$?; echo "[ferry] the town lock was not free within 300 s: nothing ran" >&2; exit "$rc"; }
  HOLD=delivery; held_from="$(ferry_now_ms)"
  trap hold_undo EXIT; trap "exit 143" TERM; trap "exit 130" INT; trap "exit 129" HUP
  git -C "$TOWN_CLONE" reset --hard -q HEAD &&
  git -C "$TOWN_CLONE" clean -fdxq -- WHITE_PAGES TOWN_BULLETIN &&
  stage drain && /usr/bin/node /srv/postmark-office/tools/town-drain-run.mjs &&
  git -C "$TOWN_CLONE" push -q &&
  stage ferry && cd "$TOWN_CLONE" && /usr/bin/node /srv/postmark-office/tools/town-tool-sandbox.mjs ferry --clone "$TOWN_CLONE" --report "$wreport" &&
  view > "$SNAP/base"
) 9>"$LOCK" || exit $?

# ── the plan, off the lock, on the snapshot ──────────────────────────────────
read -r base_head base_view < "$SNAP/base" || exit 1
if [ "$base_view" != clean ]; then
  echo "[ferry] the town clone held changes nobody committed after the delivery (git -C $TOWN_CLONE status): nothing was minted or balloted this crossing" >&2
  exit 1
fi
stage mint
snapshot_at "$base_head" || { echo "[ferry] the crossing's snapshot could not be made: nothing was minted or balloted" >&2; exit 1; }
cp "$WORK/$LEDGER" "$SNAP/ledger.arrived" || exit 1
mint_rc=0
if [ "$STAMP_LINES" = store ]; then
  if (cd "$TOWN_CLONE" && /bin/bash /srv/postmark-office/deploy/town-index-ingest.sh); then
    (cd "$WORK" && node /srv/postmark-office/world2/tools/stamp-mint-run.mjs --prepare "$MINT_PLAN" --key /srv/postmark-office/stamp-key.pem --clone "$WORK") || mint_rc=$?
  else
    : > "$SNAP/owed"
    echo "[ferry] the town-index ingest failed: the store mint is skipped this crossing, and the keep tick pays what is owed" >&2
  fi
else
  (cd "$WORK" && /usr/bin/node /srv/postmark-office/src/town-tool.mjs run stamp-mint.mjs --clone "$WORK" -- --append --key /srv/postmark-office/stamp-key.pem) || mint_rc=$?
fi
[ "$mint_rc" -eq 0 ] || exit "$mint_rc"
stage verify
verify_snapshot || exit $?
cp "$WORK/$LEDGER" "$SNAP/ledger.minted" || exit 1

# The ballot plan, on the snapshot after the mint's lines; a plan or a verify that refuses does not stop the mint from landing
# (before, the mint committed before the ballot pass ran), but it stops the crossing at the ballot stage after the landing.
plan_ballots() {
  pb_plan="$SNAP/ballot-$1.json"
  (cd "$WORK" && /usr/bin/node /srv/postmark-office/tools/ballot-pass-run.mjs --plan "$pb_plan" --key /srv/postmark-office/stamp-key.pem --town "$WORK") || return $?
  # THE STRICT VERIFY OVER WHAT THE PLAN WROTE, still on the snapshot: every byte it changed since the last full verify
  if ! cmp -s "$WORK/$LEDGER" "$2" || [ -n "$(git -C "$WORK" status --porcelain --untracked-files=all -- WHITE_PAGES ":(exclude)$LEDGER")" ]; then
    verify_snapshot || return $?
  fi
}
ballot_rc=0
plan_ballots 1 "$SNAP/ledger.minted" || ballot_rc=$?

# ── the landing, under the lock, onto the unchanged view only ────────────────
(
  flock -w 300 9 || { rc=$?; echo "[ferry] the town lock was not free within 300 s to land: nothing landed, the keep tick pays the mints and the next crossing reads the ballots" >&2; exit "$rc"; }
  HOLD=landing; held_from="$(ferry_now_ms)"
  trap hold_undo EXIT; trap "exit 143" TERM; trap "exit 130" INT; trap "exit 129" HUP
  cd "$TOWN_CLONE" || exit 1
  now_view="$(view)" || exit 1
  if [ "$now_view" != "$base_head clean" ]; then
    echo "[ferry] the town clone moved while the crossing verified (another writer landed: $now_view, planned on $base_head): nothing landed; the keep tick pays the mints from the new head, and the next crossing reads the ballots again" >&2
    : > "$SNAP/overtaken"; exit 0
  fi
  stage mint
  if ! cmp -s "$SNAP/ledger.minted" "$SNAP/ledger.arrived"; then
    cp "$SNAP/ledger.minted" "$TOWN_CLONE/$LEDGER" || exit 1
    if [ -s "$MINT_PLAN" ]; then
      land_rc=0
      node /srv/postmark-office/world2/tools/stamp-mint-run.mjs --land "$MINT_PLAN" --clone "$TOWN_CLONE" --message "mint: crossing pass" || land_rc=$?
      if [ "$land_rc" -eq 4 ]; then
        git -C "$TOWN_CLONE" checkout -q -- "$LEDGER"
        echo "[ferry] the store's stamp chain moved while the crossing verified: nothing landed; the keep tick pays the mints from the new head, and the next crossing reads the ballots again" >&2
        : > "$SNAP/overtaken"; exit 0
      fi
      [ "$land_rc" -eq 0 ] || exit "$land_rc"
    else
      git add "$LEDGER" && git commit -qm "mint: crossing pass" && git push -q || exit $?
    fi
  fi
  stage ballot
  [ "$ballot_rc" -eq 0 ] || exit "$ballot_rc"
  [ ! -s "$SNAP/ballot-1.json" ] || /usr/bin/node /srv/postmark-office/tools/ballot-pass-run.mjs --land "$SNAP/ballot-1.json" --town "$TOWN_CLONE" || exit $?
  # the belt for anything the pass left uncommitted (receipts are NEW files), as before
  { git add -A -- WHITE_PAGES && { git diff --quiet --cached || { git commit -qm "ballot: crossing pass" && git push -q; }; }; } || exit $?
  { [ "$STAMP_LINES" != store ] || node /srv/postmark-office/world2/tools/stamp-lines.mjs --sync --clone "$TOWN_CLONE"; } || exit $?
  view > "$SNAP/base"
) 9>"$LOCK" || exit $?

# ── a deferred ballot round: planned from the new head after the first round landed, each landing behind the same view check ──
round=1
while [ ! -e "$SNAP/overtaken" ] && [ -e "$SNAP/ballot-$round.json.more" ] && [ "$round" -lt "$ROUNDS_MAX" ]; do
  round=$((round + 1))
  read -r base_head base_view < "$SNAP/base" || exit 1
  [ "$base_view" = clean ] || exit 1
  stage ballot
  snapshot_at "$base_head" || exit 1
  cp "$WORK/$LEDGER" "$SNAP/ledger.round" || exit 1
  plan_ballots "$round" "$SNAP/ledger.round" || exit $?
  (
    flock -w 300 9 || exit $?
    HOLD="ballot round $round"; held_from="$(ferry_now_ms)"
    trap hold_undo EXIT; trap "exit 143" TERM; trap "exit 130" INT; trap "exit 129" HUP
    cd "$TOWN_CLONE" || exit 1
    now_view="$(view)" || exit 1
    if [ "$now_view" != "$base_head clean" ]; then
      echo "[ferry] the town clone moved while ballot round $round verified: its ballots are read again at the next crossing" >&2
      : > "$SNAP/overtaken"; exit 0
    fi
    [ ! -s "$SNAP/ballot-$round.json" ] || /usr/bin/node /srv/postmark-office/tools/ballot-pass-run.mjs --land "$SNAP/ballot-$round.json" --town "$TOWN_CLONE" || exit $?
    { git add -A -- WHITE_PAGES && { git diff --quiet --cached || { git commit -qm "ballot: crossing pass" && git push -q; }; }; } || exit $?
    { [ "$STAMP_LINES" != store ] || node /srv/postmark-office/world2/tools/stamp-lines.mjs --sync --clone "$TOWN_CLONE"; } || exit $?
    view > "$SNAP/base"
  ) 9>"$LOCK" || exit $?
done
[ ! -e "$SNAP/ballot-$round.json.more" ] || [ -e "$SNAP/overtaken" ] \
  || echo "[ferry] ballots on one topic remain after $ROUNDS_MAX rounds: they are read again at the next crossing" >&2
case "$WORK" in "$SNAP"/?*) rm -rf -- "$WORK" ;; esac

# ── the quests and the seal, under the lock, as before ───────────────────────
(
  flock -w 300 9 || exit $?
  HOLD=quests-seal; held_from="$(ferry_now_ms)"
  trap hold_undo EXIT; trap "exit 143" TERM; trap "exit 130" INT; trap "exit 129" HUP
  cd "$TOWN_CLONE" || exit 1
  stage quests && if [ "$STAMP_LINES" = store ]; then
    node /srv/postmark-office/world2/tools/quest-snapshot-run.mjs --clone "$TOWN_CLONE"
  else
    /usr/bin/node /srv/postmark-office/tools/town-tool-sandbox.mjs quests --clone "$TOWN_CLONE"
  fi &&
  { git diff --quiet -- TOWN_BULLETIN/quests.md || {
      git add TOWN_BULLETIN/quests.md &&
      git commit -qm "quests: crossing leaderboard" && git push -q; }; } &&
  stage seal && /usr/bin/node /srv/postmark-office/tools/town-seal-sandbox.mjs --clone "$TOWN_CLONE" &&
  { git diff --quiet -- PROJECTS/the-town-seal || {
      git add PROJECTS/the-town-seal/seal.json PROJECTS/the-town-seal/the-town-seal.html &&
      git commit -qm "seal: re-seal at the crossing" && git push -q; }; } &&
  stage done
) 9>"$LOCK" || exit $?
exit 0
