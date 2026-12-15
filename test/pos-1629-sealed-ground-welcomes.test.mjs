// pos-1629-sealed-ground-welcomes.test.mjs — the ground welcomes a settlement sealed reach the World's fold (POS-1629; World POS-1628).
//
// S232 printed market where the settlement held home: the office folds a ground holder's spoken welcome and rule 3's seed onto its own
// fold's input (POS-1316), and the printed World's fold never had them. The printout now writes WORLD/ground-welcomes.json, the World's
// carrier, from the office's own lines, before the World's fold (world2/tools/settlement-printout.mjs § writeSealedGroundWelcomes).
//
// What runs here is real: the seal-time bridge (§ sealedWelcomeLines: world-settlement.mjs § wordsAtSeal over a real store, the cleared
// fold of the seal's sources, ground-welcome.mjs § groundWelcomes → § consentLines), the World's encoder and tree loader from the
// office's pinned closure (src/world-pins/, POS-1078 /c), and the World's fold reading the carrier back. The worlds and words are
// invented (test/helpers/settlement-seed.mjs: ann's plot, bo's shed on it); nothing is a resident's.
//
//   node --test test/pos-1629-sealed-ground-welcomes.test.mjs

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { settlementRig, MARKS, WORLD, LAW_SHA } from "./helpers/settlement-seed.mjs";
import { sealedWelcomeLines, writeSealedGroundWelcomes, welcomeLinesForPrint, PrintoutRefusal } from "../world2/tools/settlement-printout.mjs";
import { resetSettlementCaches } from "../src/world-settlement.mjs";
import { WORLD_PIN_ROOT } from "../src/world-tool.mjs";

const store = await startStore({ db: "pos1629_sealed_ground_welcomes" });
after(() => store.stop());
const skip = store.skip ?? false;
const { asOffice, seed, speak } = settlementRig(store);

const pinned = async (name) => import(pathToFileURL(join(WORLD_PIN_ROOT, "tools", name)).href);
const { fold, loadMarks } = await pinned("marks-fold.mjs");
const { loadGroundWelcomes, GROUND_WELCOMES_REL } = await pinned("ground-welcomes.mjs");

// A crate of bo's on ann's plot, with no stamp behind it: the zero-escrow thing a seal can take (Bevel, POS-1628)
const CRATE = { slug: "bo/crate", kind: "sited", owner: "bo", body: "A crate.", geometry: { at: { x: 12, y: 12 }, extent: { w: 2, h: 2 } }, parent: null, data: { date: "2026-10-01T00:00:02Z", tier: "market" } };
const S11_MARKS = [MARKS.plot, MARKS.bench, MARKS.yard, MARKS.shed, MARKS.name, CRATE];
const WELCOMES_ON = { counted: true, cutover: "S10", settlement_inferred: 11, how: "row", welcomes: true };
// the households the seal's fold reads (no register: the printed roster at law_sha, law_projection 'roster'), invented
const HOUSES = { ann: "hh:ann", bo: "hh:bo", cy: "hh:cy" };
const roster = async (c) => { for (const [h, hh] of Object.entries(HOUSES)) await c.query("INSERT INTO law_projection (law_sha, kind, path, key, data) VALUES ($1, 'roster', 'WORLD/households.json', $2, $3)", [LAW_SHA, h, JSON.stringify({ household: hh })]); };
const header = (id = 2) => asOffice(async (p) => (await p.query("SELECT * FROM world_snapshots WHERE id = $1", [id])).rows[0]);
const linesOf = async (S) => { resetSettlementCaches(); return asOffice((p) => sealedWelcomeLines((sql, args) => p.query(sql, args), S, { world: WORLD })); };
const plain = (lines) => Object.fromEntries([...lines].map(([g, w]) => [g, { ...w }]));

// THE PRINTED TREE: the marks the printout wrote, as the World's tree loader reads them (records, not a fold's published marks)
const rec = (m) => [m.slug, `---\nkind: ${m.kind}\nby: ${m.owner}\ndate: ${m.data.date}\nat: { x: ${m.geometry.at.x}, y: ${m.geometry.at.y} }\nextent: { w: ${m.geometry.extent.w}, h: ${m.geometry.extent.h} }\n---\n\n${m.body}\n`];
function printedTree(marks, { households = {} } = {}) {
  const world = tempDir("pos1629-world-");
  for (const [slug, text] of marks.map(rec)) {
    const dir = join(world, "WORLD", "marks", slug.split("/")[1]);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "mark.md"), text);
  }
  writeFileSync(join(world, "WORLD", "households.json"), JSON.stringify({ households }));
  return world;
}
const SEAL = (n = 11) => ({ sealed_settlement: n, id: String(n - 9), digest: `sha256:${"a".repeat(64)}` });
const tierIn = (world, id, { carrier = true } = {}) => {
  const welcomes = carrier ? loadGroundWelcomes(join(world, GROUND_WELCOMES_REL)) : null;
  const state = fold({ marks: loadMarks(join(world, "WORLD", "marks")), terrain: [], stakes: [], households: JSON.parse(readFileSync(join(world, "WORLD", "households.json"), "utf8")).households, welcomes });
  return { tier: state.marks.find((m) => m.id === id)?.tier, receipt: state.groundWelcomes ?? null };
};

// ann welcomes bo's shed on her plot, and says neutral on bo's crate there, both before S11's seal; S11 holds the crate (taken)
const SEALED_WORDS = [{ actor: "ann", on: "bo/shed", stance: "welcomed" }, { actor: "ann", on: "bo/crate", stance: "neutral" }];
const sealWith = (o = {}) => seed({ sealWords: SEALED_WORDS, s11Marks: S11_MARKS, s11Stances: WELCOMES_ON, before: roster, ...o });
const PRINTED = [MARKS.plot, MARKS.bench, MARKS.yard, MARKS.shed];             // S11's printed tree: the crate it took is not in it
const CRATE_TAKEN = new Map([["bo/crate", { slug: "bo/crate", held: "town-return", mark: "bo/crate" }]]);

test("THE SEAL'S WELCOME REACHES THE WORLD'S FOLD: the real bridge's line, carried and bound, makes bo's shed home on ann's plot; with no carrier it is market", { skip }, async () => {
  await sealWith();
  const got = await linesOf(await header());
  assert.equal(got.applies, true);
  assert.deepEqual(plain(got.lines), { "ann/plot": { "bo/shed": "welcomed", "bo/crate": null } }, "the office's own lines, off S11's cleared fold with S11's words");
  const world = printedTree(PRINTED, { households: HOUSES });
  const out = await writeSealedGroundWelcomes(world, SEAL(), { ...got, held: CRATE_TAKEN });
  // THE CARRIER, before any fold, in the World's own format
  const doc = loadGroundWelcomes(join(world, GROUND_WELCOMES_REL));
  assert.deepEqual(doc.seal, { settlement: "S11", snapshot: "2", digest: `sha256:${"a".repeat(64)}` });
  assert.equal(doc.lines.length, 1);
  const [line] = doc.lines;
  assert.deepEqual({ ...line, record: line.record.length }, { ground: "ann/plot", holder: "hh:ann", thing: "bo/shed", word: "welcomed", record: 64, claim: null, seed: false, spoken: "welcomed" },
    "the spoken welcome, bound to the ground's holder and the thing's printed record; spoken and seed kept apart");
  // THE FOLD READS IT: home with the carrier, market without (suppressing it is the falsifier)
  const withIt = tierIn(world, "bo/shed");
  assert.equal(withIt.tier, "home", "the settlement held home, and the printed World now agrees");
  assert.deepEqual(withIt.receipt.applied.map((l) => [l.ground, l.thing, l.word]), [["ann/plot", "bo/shed", "welcomed"]], `the surviving line is bound: ${JSON.stringify(withIt.receipt)}`);
  assert.deepEqual(withIt.receipt.unbound, []);
  assert.equal(tierIn(world, "bo/shed", { carrier: false }).tier, "market", "without the carrier the World prints market, as S232 did");
  // THE ABSENCE S DECIDED: the crate's neutral line is left out, named with the seal's own decision, and nothing comes back
  assert.deepEqual(out, { path: GROUND_WELCOMES_REL, lines: 1, omitted: [{ ground: "ann/plot", thing: "bo/crate", word: null, absent: [{ id: "bo/crate", held: "town-return" }] }], applies: true });
  assert.equal(loadMarks(join(world, "WORLD", "marks")).some((m) => m.id === "bo/crate"), false, "no record is resurrected");
});

test("AN ABSENCE THE SEAL DID NOT DECIDE IS REFUSED BY NAME: the same crate line with no held entry stops the printout, and no carrier is written", { skip }, async () => {
  await sealWith();
  const got = await linesOf(await header());
  const world = printedTree(PRINTED, { households: HOUSES });
  await assert.rejects(writeSealedGroundWelcomes(world, SEAL(), { ...got, held: new Map() }),
    (e) => e instanceof PrintoutRefusal && e.reason === "ground-welcomes-unbound" && /bo\/crate/.test(e.detail) && /nothing was printed/.test(e.detail));
  assert.equal(existsSync(join(world, GROUND_WELCOMES_REL)), false, "nothing written for a line that cannot be bound");
});

test("A WORD AFTER THE SEAL CANNOT ALTER IT: ann's later neutral on the shed leaves S11's welcome as sealed", { skip }, async () => {
  await sealWith();
  const before = plain((await linesOf(await header())).lines);
  await speak({ actor: "ann", on: "bo/shed", stance: "neutral", at: "2026-10-20T00:00:00Z" });
  assert.deepEqual(plain((await linesOf(await header())).lines), before, "S11's lines are its seal's");
  assert.equal(before["ann/plot"]["bo/shed"], "welcomed");
});

test("EVERY PRINTOUT WRITES ITS OWN SEAL'S CARRIER: a seal that recorded no welcomes, or counts no stance, carries an explicit empty one over a stale file", { skip }, async () => {
  const world = printedTree(PRINTED, { households: HOUSES });
  await sealWith();
  await writeSealedGroundWelcomes(world, SEAL(11), { ...(await linesOf(await header())), held: CRATE_TAKEN });
  assert.equal(loadGroundWelcomes(join(world, GROUND_WELCOMES_REL)).lines.length, 1, "control: S11's carrier holds its welcome");
  // a seal sealed before it recorded welcomes (POS-1316 C): the same words, no lines
  await sealWith({ s11Stances: { ...WELCOMES_ON, welcomes: undefined } });
  const legacy = await linesOf(await header());
  assert.equal(legacy.applies, false);
  assert.equal(legacy.lines.size, 0);
  await writeSealedGroundWelcomes(world, SEAL(12), { ...legacy, held: new Map() });
  const after = loadGroundWelcomes(join(world, GROUND_WELCOMES_REL));
  assert.deepEqual([after.seal.settlement, after.lines], ["S12", []], "the stale S11 carrier is replaced, never left and never deleted");
  assert.equal(tierIn(world, "bo/shed").tier, "market", "and the World folds this seal's (no) welcomes, not yesterday's");
  // a seal that counts no stance at all: no words are read, an empty carrier still
  await sealWith({ s11Stances: null });
  const none = await linesOf(await header());
  assert.deepEqual([none.applies, none.lines.size], [false, 0]);
});

test("A RETRY OF THE SAME SEAL WRITES THE SAME BYTES", { skip }, async () => {
  await sealWith();
  const world = printedTree(PRINTED, { households: HOUSES });
  const bytes = async () => {
    await writeSealedGroundWelcomes(world, SEAL(), { ...(await linesOf(await header())), held: CRATE_TAKEN });
    return readFileSync(join(world, GROUND_WELCOMES_REL), "utf8");
  };
  const first = await bytes();
  assert.equal(await bytes(), first);
});

test("welcomeLinesForPrint leaves out only what S held; any other absence is kept for the encoder to refuse; present lines are untouched", () => {
  const lines = new Map([["g/plot", { "t/held": null, "t/lost": "welcomed", "t/here": "welcomed" }], ["g/gone", { "t/here": "welcomed" }]]);
  const printed = new Set(["g/plot", "t/here"]);
  const held = new Map([["t/held", { held: "limit" }], ["g/gone", { held: "town-return" }]]);
  const out = welcomeLinesForPrint(lines, { printed, held });
  assert.deepEqual(plain(out.lines), { "g/plot": { "t/lost": "welcomed", "t/here": "welcomed" } });
  assert.deepEqual(out.omitted, [
    { ground: "g/plot", thing: "t/held", word: null, absent: [{ id: "t/held", held: "limit" }] },
    { ground: "g/gone", thing: "t/here", word: "welcomed", absent: [{ id: "g/gone", held: "town-return" }] },
  ]);
});
