// ground-welcomes.mjs — THE GROUND WELCOMES A SETTLEMENT SEALED, CARRIED INTO THE WORLD'S FOLD (POS-1628; WLD-268, Darko 2026-12-01).
//
// THE GAP. A thing stands `home` on another household's ground when that ground welcomes it (mark-standing.mjs § groundVerdict reads
// the nearest ground's consent map). Since POS-1316 the office's settlement knows two welcomes no record of the World carries: a ground
// holder's SPOKEN welcomed, and rule 3's SEED ("whenever a thing's ownership passes to another household while it stands on the giving
// household's ground, it is taken as welcomed on that ground, with no second word"). The office writes them onto the fold's input
// (office src/ground-welcome.mjs § consentLines → § withWelcomes), so the store says `home`. The printed World's fold never had them,
// so S232 printed the bottle and 73 spoken-welcome marks `market` (POS-1628).
//
// THE CARRIER: WORLD/ground-welcomes.json, written by the settlement's printout beside the marks and BEFORE the World's fold, from the
// lines the office has already resolved (its § consentLines: named ground → named thing → welcomed, or null where a neutral removes a
// welcome). The World neither replays ownership events nor decides which word wins: a line says what the settlement concluded, and
// this file only checks that the line still describes the record in front of it. Each line is bound:
//
//   ground, holder   the ground the line is written on and the household holding it when it was resolved. It applies only while that
//                    ground's household in this fold is still that holder; only the ground named, never every ground of the house,
//                    and the standing walk reads it only while that ground is still the thing's NEAREST ground (a nearer or different
//                    ground answers instead, by the walk's own rule).
//   thing, record    the thing and a digest of its printed version (§ recordVersion). An amendment reopens every word (WLD-268), so a
//                    record that is not the version the line was resolved for does not take it.
//   claim            the office's version id for the thing, as provenance (the World cannot read it).
//   seed, spoken     where the conclusion came from, kept apart: `seed` (a proved rule-3 transfer names this ground) and `spoken` (the
//                    holder household's own latest ground word: welcomed, neutral, or none). Neither is a decision here.
//   seal             which sealed settlement the lines are the welcomes of.
//
// THE APPLICATION IS A TRANSIENT READ VIEW (§ overlayGroundWelcomes): for the length of one fold the bound lines sit beside each named
// ground's own consent map, which consent.mjs § consentMap reads, exactly as the office's withWelcomes merges them (an authored
// `opposed` stays opposed; `null` removes an authored welcomed). Nothing is written into a record, a mark.md or an authored consent
// map, a seed never becomes anyone's speech, and when the fold returns the view is gone.
//
// ABSENT IS THE OLD WORLD: no carrier, no welcomes, every fold as before. A carrier that is there and malformed is never read as empty:
// it throws, and the fold's caller refuses.
//
// PURE but for the two readers at the end (a file, or a committed ref).

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { CONSENT_FIELD, EFFECTIVE_CONSENT } from "./consent.mjs";

export const GROUND_WELCOMES_REL = "WORLD/ground-welcomes.json";
export const GROUND_WELCOMES_FORMAT = "postmark-ground-welcomes";
export const GROUND_WELCOMES_VERSION = 1;

export class GroundWelcomesError extends Error {}
const bad = (message) => { throw new GroundWelcomesError(`${GROUND_WELCOMES_REL}: ${message}`); };

const isObj = (x) => x != null && typeof x === "object" && !Array.isArray(x);
const isStr = (x) => typeof x === "string" && x.length > 0;
const HEX64 = /^[0-9a-f]{64}$/;

/**
 * THE VERSION A LINE IS BOUND TO: a digest of EVERYTHING the thing's printed record says, read off the tree loader's record (the
 * fold's input, and what a snapshot export carries). Every authored field counts, whatever its name: the body, the geometry, the
 * owner and holder, `value`, `requires`, the date, any data a class adds. That is the office's binding (POS-1615: "Any change to body or
 * geometry, or to any other data field, is an amendment and ends the seed"; town-stance.mjs: an amendment reopens every word), and the
 * World asks it of the printed record rather than draw a smaller line of its own. The printout writes a fresh carrier with every
 * settlement, so the gift's own ownership write, which the office exempts, is already folded into the version the line names.
 *
 * Left out, because they are where the record is FILED and not what it says (the loader derives them): the id and slug (the thing
 * itself), `household` (the loader's copy of `by`), `parent` (the directory's edge, which the office's comparison leaves out too), and
 * every `_`-prefixed field (the loader's and the fold's own working fields: `_dir`, `_fileAt`, `_origin`, `_frameId`, `_cred` …). The
 * position is the WORLD position the loader composes, so a framing change that keeps it (the reparent verb) keeps the version.
 * Not a fold's published mark: that view drops authored fields, so it cannot carry the version and is not read here.
 */
const FILED_NOT_SAID = new Set(["id", "slug", "household", "parent"]);
export function recordVersion(mark) {
  const canon = (v) => {
    if (Array.isArray(v)) return v.map((x) => (x === undefined ? null : canon(x)));
    if (v && typeof v === "object") {
      const out = {};
      for (const k of Object.keys(v).sort()) if (v[k] !== undefined && typeof v[k] !== "function") out[k] = canon(v[k]);
      return out;
    }
    return typeof v === "number" && !Number.isFinite(v) ? null : v;
  };
  const said = {};
  for (const k of Object.keys(mark ?? {}).sort()) {
    if (k.startsWith("_") || FILED_NOT_SAID.has(k) || mark[k] === undefined) continue;
    said[k] = canon(mark[k]);
  }
  return createHash("sha256").update(JSON.stringify(said)).digest("hex");
}

/**
 * A mark's household in a fold over `households`: marks-fold.mjs § the household grain, `_cred = credHh(ownedBy(mk) ?? mk.household)`,
 * with `credHh(h) = households[h] ?? "solo:" + h`. A fold's published mark already carries it as `declared_household`.
 */
export function householdIn(mark, households = null) {
  if (mark?.declared_household) return mark.declared_household;
  const handle = mark?.owned_by ?? mark?.household ?? mark?.by;
  if (handle == null) return null;
  return households?.[handle] ?? `solo:${handle}`;
}

/**
 * THE ENCODER, for the settlement's printout (Office world2/tools/settlement-printout.mjs, before its fold).
 *   seal        { settlement, snapshot, digest }: the sealed settlement these are the welcomes of
 *   lines       office ground-welcome.mjs § consentLines(welcomes, base): Map(groundId → { [thing]: "welcomed" | null })
 *   welcomes    the same § groundWelcomes(...) result: read ONLY to label each line's provenance (`seed`, `spoken`), never to decide one
 *   versions    the read's versions (town-stance.mjs § readVersionsAtSeal), or null: `claim` is `versions.get(thing).current.id`
 *   marks       the printed tree's records (marks-fold.mjs § loadMarks over the printout's WORLD/marks), which the fold will read; the
 *               loader's records and not a fold's published marks, which drop authored fields the version reads (§ recordVersion)
 *   households  the household registry the fold reads (WORLD/households.json's `households`)
 * → the carrier document. Throws when a line names a ground or thing the printed tree does not hold: a line that cannot be bound is
 * never written.
 *
 * EVERY PRINTOUT WRITES ONE, under its own seal: with no lines when the settlement resolved none or sealed before it recorded welcomes
 * (`lines` empty or absent). A carrier is never left from a prior settlement and never deleted, so the fold always reads the welcomes of
 * the settlement it prints.
 */
export function encodeGroundWelcomes({ seal, lines, welcomes = null, versions = null, marks, households = null }) {
  if (!isObj(seal) || !isStr(seal.settlement)) bad("the seal must name its settlement");
  const byId = new Map((marks ?? []).filter((m) => m?.id && !m._error).map((m) => [m.id, m]));
  const out = [];
  const entries = lines instanceof Map ? [...lines] : Object.entries(lines ?? {});
  for (const [ground, words] of entries) {
    for (const [thing, word] of Object.entries(words ?? {})) {
      if (word !== "welcomed" && word !== null) bad(`${ground} → ${thing}: a line's word is "welcomed" or null, not ${JSON.stringify(word)}`);
      const g = byId.get(ground), t = byId.get(thing);
      if (!g) bad(`${ground} → ${thing}: the printed tree holds no ground ${ground}`);
      if (!t) bad(`${ground} → ${thing}: the printed tree holds no thing ${thing}`);
      const holder = householdIn(g, households);
      if (holder == null) bad(`${ground} → ${thing}: the ground has no household`);
      const seed = welcomes?.seeds?.get?.(thing);
      const spoken = welcomes?.spoken?.get?.(thing)?.get?.(holder)?.stance ?? null;
      out.push({
        ground, holder, thing, word,
        record: recordVersion(t),
        claim: versions?.get?.(thing)?.current?.id != null ? String(versions.get(thing).current.id) : null,
        seed: !!seed && seed.ground === ground,
        spoken: spoken === "welcomed" || spoken === "neutral" ? spoken : null,
      });
    }
  }
  out.sort((a, b) => (a.ground === b.ground ? (a.thing < b.thing ? -1 : a.thing > b.thing ? 1 : 0) : a.ground < b.ground ? -1 : 1));
  return readGroundWelcomes({
    format: GROUND_WELCOMES_FORMAT, version: GROUND_WELCOMES_VERSION,
    seal: { settlement: String(seal.settlement), snapshot: seal.snapshot != null ? String(seal.snapshot) : null, digest: seal.digest != null ? String(seal.digest) : null },
    lines: out,
  });
}

/** The carrier's bytes: one line per welcome, sorted, so a printout's diff shows which welcomes moved. */
export function serializeGroundWelcomes(doc) {
  const d = readGroundWelcomes(doc);
  const head = JSON.stringify({ format: d.format, version: d.version, seal: d.seal });
  return `${head.slice(0, -1)},\n "lines": [${d.lines.map((l) => `\n  ${JSON.stringify(l)}`).join(",")}${d.lines.length ? "\n " : ""}]\n}\n`;
}

/** THE READER: a carrier document (or its text), validated whole. Throws GroundWelcomesError on any malformed part; never empties one. */
export function readGroundWelcomes(input) {
  let doc = input;
  if (typeof input === "string") { try { doc = JSON.parse(input); } catch (e) { bad(`not JSON (${e.message})`); } }
  if (!isObj(doc)) bad("not a JSON object");
  if (doc.format !== GROUND_WELCOMES_FORMAT) bad(`format ${JSON.stringify(doc.format ?? null)}, not ${GROUND_WELCOMES_FORMAT}`);
  if (doc.version !== GROUND_WELCOMES_VERSION) bad(`version ${JSON.stringify(doc.version ?? null)}: this World reads version ${GROUND_WELCOMES_VERSION} only`);
  if (!isObj(doc.seal) || !isStr(doc.seal.settlement)) bad("the seal must name its settlement");
  if (!Array.isArray(doc.lines)) bad("no lines array");
  const seen = new Set();
  const lines = doc.lines.map((l, i) => {
    const at = `line ${i + 1}`;
    if (!isObj(l)) bad(`${at} is not an object`);
    for (const k of ["ground", "holder", "thing"]) if (!isStr(l[k])) bad(`${at} has no ${k}`);
    if (l.word !== "welcomed" && l.word !== null) bad(`${at}: word is "welcomed" or null`);
    if (typeof l.record !== "string" || !HEX64.test(l.record)) bad(`${at}: record is the thing's version digest (64 hex)`);
    if (l.claim !== null && !isStr(l.claim)) bad(`${at}: claim is the office's version id or null`);
    if (typeof l.seed !== "boolean") bad(`${at}: seed is true or false`);
    if (l.spoken !== null && l.spoken !== "welcomed" && l.spoken !== "neutral") bad(`${at}: spoken is "welcomed", "neutral" or null`);
    if (l.ground === l.thing) bad(`${at}: a ground does not welcome itself`);
    const key = `${l.ground}\u0000${l.thing}`;
    if (seen.has(key)) bad(`${at}: a second line for ${l.thing} on ${l.ground}`);
    seen.add(key);
    return { ground: l.ground, holder: l.holder, thing: l.thing, word: l.word, record: l.record, claim: l.claim, seed: l.seed, spoken: l.spoken };
  });
  return Object.freeze({ format: doc.format, version: doc.version, seal: Object.freeze({ settlement: doc.seal.settlement, snapshot: doc.seal.snapshot ?? null, digest: doc.seal.digest ?? null }), lines: Object.freeze(lines) });
}

/**
 * Which lines bind to these records, and the consent each named ground reads with them. PURE.
 * → `{ consent: Map(groundId → the ground's effective consent map), applied: [line], unbound: [{ line, why }] }`
 */
export function effectiveConsent(marks, doc, { households = null } = {}) {
  const consent = new Map(), applied = [], unbound = [];
  if (!doc) return { consent, applied, unbound };
  const byId = new Map();
  for (const m of marks ?? []) if (m?.id && !m._error && !byId.has(m.id)) byId.set(m.id, m);
  for (const line of doc.lines) {
    const ground = byId.get(line.ground), thing = byId.get(line.thing);
    let why = null;
    if (!ground) why = "the ground is not in this tree";
    else if (!thing) why = "the thing is not in this tree";
    else if (householdIn(ground, households) !== line.holder) why = `the ground is held by ${householdIn(ground, households)}, not ${line.holder}`;
    else if (recordVersion(thing) !== line.record) why = "the thing is not the version the welcome was resolved for";
    if (why) { unbound.push({ line, why }); continue; }
    const authored = consent.get(line.ground) ?? { ...(isObj(ground[CONSENT_FIELD]) ? ground[CONSENT_FIELD] : {}) };
    // the office's withWelcomes, line for line: a word already on the ground's own map that says opposed stays opposed; null is a neutral,
    // the welcome's absence, which removes an authored welcomed
    if (authored[line.thing] === "opposed") { unbound.push({ line, why: "the ground's own map opposes the thing" }); consent.set(line.ground, authored); continue; }
    if (line.word === null) delete authored[line.thing]; else authored[line.thing] = line.word;
    consent.set(line.ground, authored);
    applied.push(line);
  }
  return { consent, applied, unbound };
}

/**
 * THE FOLD'S VIEW (marks-fold.mjs § fold, `welcomes`): the bound lines laid beside each named ground's consent map, where
 * consent.mjs § consentMap reads them, for as long as the caller holds the view. `lift()` takes every one away again. The records'
 * own fields are not touched: the view is a non-enumerable symbol property, which no JSON, spread or structured clone carries.
 */
export function overlayGroundWelcomes(marks, doc, { households = null } = {}) {
  const { consent, applied, unbound } = effectiveConsent(marks, doc, { households });
  const laid = [];
  for (const m of marks ?? []) {
    if (!m?.id || !consent.has(m.id) || Object.prototype.hasOwnProperty.call(m, EFFECTIVE_CONSENT)) continue;
    Object.defineProperty(m, EFFECTIVE_CONSENT, { value: Object.freeze({ ...consent.get(m.id) }), configurable: true, enumerable: false, writable: false });
    laid.push(m);
  }
  return { applied, unbound, lift() { for (const m of laid) delete m[EFFECTIVE_CONSENT]; laid.length = 0; } };
}

/** The carrier in a tree: null when there is none (the old World), the validated document when there is, and a throw when it is malformed. */
export function loadGroundWelcomes(path) {
  if (!existsSync(path)) return null;
  return readGroundWelcomes(readFileSync(path, "utf8"));
}

/** The carrier committed at `ref` (main's, for a pull request's projection and gate): null when that commit has none; a throw when malformed. */
export function groundWelcomesAt(repo, ref) {
  let text;
  try { execFileSync("git", ["-C", repo, "rev-parse", "--verify", "-q", `${ref}^{commit}`], { stdio: ["ignore", "pipe", "pipe"] }); }
  catch { bad(`${ref} is not a commit in ${repo}, so whether it carries welcomes cannot be read`); }
  try { execFileSync("git", ["-C", repo, "cat-file", "-e", `${ref}:${GROUND_WELCOMES_REL}`], { stdio: ["ignore", "pipe", "pipe"] }); }
  catch { return null; }
  try { text = execFileSync("git", ["-C", repo, "show", `${ref}:${GROUND_WELCOMES_REL}`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }); }
  catch (e) { bad(`at ${ref} could not be read (${String(e.stderr ?? e.message).trim().slice(0, 160)})`); }
  return readGroundWelcomes(text);
}
