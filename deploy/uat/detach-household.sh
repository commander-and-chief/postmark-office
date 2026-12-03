#!/usr/bin/env bash
# deploy/uat/detach-household.sh — un-join ONE household on UAT, leaving the stamp record green (POS-1330).
#
#   sudo bash deploy/uat/detach-household.sh --household <slug> [--account <gh_id>]... --dry-run
#   sudo bash deploy/uat/detach-household.sh --household <slug> [--account <gh_id>]... --apply --confirm <digest> --note "<who, which issue>"
#
# Darko, 2026-12-03 (CORE-210/a): "Un-join testers the present way and accept the red record on the test site this
# week" — the option he chose ends "Rivet builds a detach the check does not trip, on the week 50 train." This is that
# detach. What it does, and why the stamp record stays green, is tools/uat-detach-household.mjs's header; README.md §
# Detaching one household says how Jetto runs it and what it needs first.
#
# THE FENCE, BEFORE ANY EFFECT. This wrapper refuses prod's box (lib.sh: a world2_dev database, prod's hostname), a box
# with no UAT marker, and a missing `uat` user. It reads the office's OWN store binding from /etc/postmark-office.env and
# refuses unless it is exactly UAT's (office_api on loopback port 5432, database world2_uat): the detach must write the
# store the running UAT sign-in reads. It refuses an office that has not loaded the overlay's code (the unit started
# before the release carrying it). Then it runs the backend as `uat`, with a clean environment, the password in a pipe,
# and UAT's town clone for the ledger check. The backend holds the same fence again on its own (a direct call is no road
# around this one) and reads the connected database and role back from the server inside its transaction.
#
# No argument moves the target: the backend refuses --db, --url and every PG* target variable, and this wrapper refuses
# --town and --password-stdin (it supplies both). Nothing here prints the password; nothing here prints a key or a hash.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/lib.sh"

OFFICE=/srv/postmark-office
OFFICE_ENV=/etc/postmark-office.env
OFFICE_UNIT=postmark-office.service
NODE=/usr/bin/node
TRUST=/etc/postmark-uat/stamp-trust.json   # src/stamp-trust.mjs § UAT_TRUST_PATH: the keep's verifier trust on UAT

uat_require_root
uat_refuse_prod
uat_require_marker
uat_require_user

for a in "$@"; do
  case "$a" in --town|--password-stdin) uat_die "$a is this wrapper's to supply, never the caller's." ;; esac
done

# One value from the office's env file, as systemd reads it (a surrounding pair of quotes stripped). Prints nothing when absent.
env_value() { # <name>
  local line
  line="$(grep -E "^$1=" "$OFFICE_ENV" | tail -n 1)" || return 0
  line="${line#*=}"
  case "$line" in \"*\") line="${line#\"}"; line="${line%\"}" ;; \'*\') line="${line#\'}"; line="${line%\'}" ;; esac
  printf '%s' "$line"
}

[ -r "$OFFICE_ENV" ] || uat_die "cannot read $OFFICE_ENV (the UAT office's env file)."
url="$(env_value WORLD2_PG_URL)"
re='^postgres(ql)?://office_api:([^@/]+)@(localhost|127\.0\.0\.1):5432/world2_uat$'
[[ "$url" =~ $re ]] || uat_die "the office's WORLD2_PG_URL is not UAT's fixed binding (office_api on localhost:5432, database world2_uat), so a detach could not be the store its sign-in reads. Nothing was run."
# A connection string percent-encodes the password and the backend takes it raw: decoded here, in a pipe, never an argument.
pw="$(printf '%s' "${BASH_REMATCH[2]}" | "$NODE" -e 'let s = ""; process.stdin.on("data", (c) => { s += c; }).on("end", () => process.stdout.write(decodeURIComponent(s)));')" \
  || uat_die "the office's store password could not be read from its connection string."
unset url

town="$(env_value TOWN_CLONE)"
case "$town" in /*) ;; *) uat_die "the office's TOWN_CLONE ($town) is not an absolute path." ;; esac
[ -f "$town/WHITE_PAGES/stamp-ledger.md" ] || uat_die "the office's TOWN_CLONE ($town) holds no stamp ledger to check the detach against."

# The running sign-in must read the overlay: the release carries the code, and the office was started after it landed.
code="$OFFICE/src/uat-live-attachments.mjs"
[ -f "$code" ] && [ -f "$OFFICE/tools/uat-detach-household.mjs" ] || uat_die "the carried release has no UAT overlay ($code): carry a release with POS-1330 first."
systemctl is-active --quiet "$OFFICE_UNIT" || uat_die "$OFFICE_UNIT is not running: a detach is only honoured by a running office that reads the overlay."
started="$(date -d "$(systemctl show -p ActiveEnterTimestamp --value "$OFFICE_UNIT")" +%s 2>/dev/null)" || uat_die "cannot read when $OFFICE_UNIT started."
for f in "$code" "$OFFICE/src/oauth.mjs"; do
  [ "$(stat -c %Y "$f")" -le "$started" ] || uat_die "$OFFICE_UNIT started before $f changed: restart it so its sign-in reads the overlay, then run this again."
done

extra=()
[ -f "$TRUST" ] && extra+=("STAMP_UAT_TRUST=$TRUST")
uat_say "detach: $(printf '%q ' "$@")(as $UAT_USER, against world2_uat as office_api; the ledger checked in $town)"
printf '%s' "$pw" | runuser -u "$UAT_USER" -- env -i PATH=/usr/bin:/bin HOME=/nonexistent LANG=C.UTF-8 "${extra[@]}" \
  "$NODE" "$OFFICE/tools/uat-detach-household.mjs" --password-stdin --town "$town" "$@"
