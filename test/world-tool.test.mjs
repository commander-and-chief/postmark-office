// world-tool.test.mjs — the office runs only the World code it pinned, for the two next to the store (POS-1078 /a).
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/world-tool.test.mjs
//
// LAW (Darko, POS-1078 /a, 2026-11-16, "Only the store ones"; the rule it extends,
// POS-994 /b, 2026-11-15): "Every place the office runs town code next to a key or
// the store, it runs a reviewed, pinned copy, and a mismatch stops that part by name."
// Held here:
//   · a World folder equal to the pins loads the PINNED file; one that differs in the
//     module or anywhere in its closure stops, naming the file;
//   · the falsifier: a World that changes only AFTER the check never runs;
//   · the office's own pins are whole (marks-fold, consent, their closure) and equal
//     to the World at their commit;
//   · the control: the pinned copy and the clone's copy compute the same fold.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { gitBlobSha, readPins } from "../src/town-tool.mjs";
import { WORLD_MODULES, WORLD_PIN_ROOT, WorldPinMismatch, WorldToolUnpinned, importWorldTool, isWorldPinStop, worldTool } from "../src/world-tool.mjs";
import { checkWorldPins, collectWorld, worldManifest } from "../tools/world-pins.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LAW = '"a mismatch stops that part by name" (POS-994 /b, extended to marks-fold and consent by POS-1078 /a)';

// A tiny World: the two modules, a closure file, and the office's pins of them.
function fixture(files) {
  const base = tempDir("world-tool-");
  const world = join(base, "world"), pins = join(base, "pins");
  const write = (dir, p, text) => { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), text); };
  for (const [p, text] of Object.entries(files)) { write(world, p, text); write(pins, p, text); }
  const read = (p) => Buffer.from(files[p]);
  writeFileSync(join(pins, "PINS.json"), JSON.stringify(worldManifest(collectWorld(read), { worldCommit: "d".repeat(40), readAt: "2026-11-30T00:00:00Z" })));
  return { base, world, pins, write, done: () => rmSync(base, { recursive: true, force: true }) };
}

const WORLD = {
  "tools/marks-fold.mjs": 'import { ring } from "./geometry.mjs";\nimport { word } from "./consent.mjs";\nexport const who = "pinned";\nexport const r = ring;\nexport const w = word;\n',
  "tools/consent.mjs": 'import { ring } from "./geometry.mjs";\nexport const word = "yes";\nexport const r = ring;\n',
  "tools/geometry.mjs": 'export const ring = "square";\n',
};

test("a World equal to the pins returns the PINNED path, never the World's", () => {
  const f = fixture(WORLD);
  try {
    for (const m of WORLD_MODULES) {
      const p = worldTool(f.world, m, { root: f.pins });
      assert.equal(p, join(f.pins, "tools", m));
      assert.ok(!resolve(p).startsWith(resolve(f.world)));
    }
  } finally { f.done(); }
});

test("marks-fold itself differs by one byte: the step stops, naming the file and both blobs", () => {
  const f = fixture(WORLD);
  try {
    f.write(f.world, "tools/marks-fold.mjs", WORLD["tools/marks-fold.mjs"] + " ");
    assert.throws(() => worldTool(f.world, "marks-fold.mjs", { root: f.pins }), (e) =>
      e instanceof WorldPinMismatch && e.code === "WORLD_PIN_MISMATCH" && e.file === "tools/marks-fold.mjs" &&
      e.pinned === gitBlobSha(Buffer.from(WORLD["tools/marks-fold.mjs"])) && /this step stops/.test(e.message) &&
      /tools\/world-pins\.mjs/.test(e.message) && isWorldPinStop(e), LAW);
  } finally { f.done(); }
});

test("a file in the closure differs (geometry): both modules that reach it stop on THAT file", () => {
  const f = fixture(WORLD);
  try {
    f.write(f.world, "tools/geometry.mjs", 'export const ring = "round";\n');
    for (const m of WORLD_MODULES) assert.throws(() => worldTool(f.world, m, { root: f.pins }), (e) => e instanceof WorldPinMismatch && e.file === "tools/geometry.mjs", LAW);
  } finally { f.done(); }
});

test("consent differs: consent stops, and so does marks-fold, which imports it", () => {
  const f = fixture(WORLD);
  try {
    f.write(f.world, "tools/consent.mjs", WORLD["tools/consent.mjs"].replace('"yes"', '"no"'));
    for (const m of WORLD_MODULES) assert.throws(() => worldTool(f.world, m, { root: f.pins }), (e) => e instanceof WorldPinMismatch && e.file === "tools/consent.mjs", LAW);
  } finally { f.done(); }
});

test("a World without a closure file stops too, saying so", () => {
  const f = fixture(WORLD);
  try {
    rmSync(join(f.world, "tools", "geometry.mjs"));
    assert.throws(() => worldTool(f.world, "consent.mjs", { root: f.pins }), (e) => e instanceof WorldPinMismatch && e.found === null && /has no such file/.test(e.message));
  } finally { f.done(); }
});

test("a module the office never pinned is refused by name (walk.mjs is accepted as it is, never through this loader)", () => {
  const f = fixture(WORLD);
  try {
    assert.throws(() => worldTool(f.world, "walk.mjs", { root: f.pins }), (e) => e instanceof WorldToolUnpinned && e.file === "tools/walk.mjs" && isWorldPinStop(e));
  } finally { f.done(); }
});

test("pins inside the World folder are refused: the World never vouches for itself", () => {
  const f = fixture(WORLD);
  try {
    assert.throws(() => worldTool(f.world, "marks-fold.mjs", { root: join(f.world, "tools") }), /inside the World folder/);
    assert.throws(() => worldTool(f.world, "marks-fold.mjs", { root: f.world }), /inside the World folder/);
  } finally { f.done(); }
});

test("FALSIFIER: the World changes after the check, and its code never runs", async () => {
  const f = fixture(WORLD);
  const marker = join(f.base, "the-world-ran");
  try {
    const checked = worldTool(f.world, "marks-fold.mjs", { root: f.pins });
    // A World PR lands between the check and the load: the World's module now
    // writes a marker the moment it is evaluated.
    f.write(f.world, "tools/marks-fold.mjs",
      `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, "ran");\nexport const who = "world";\n`);
    const mod = await import(pathToFileURL(checked).href);
    assert.equal(mod.who, "pinned");
    assert.equal(mod.r, "square", "the closure loaded is the pinned one too");
    assert.equal(existsSync(marker), false, "the World's code ran");
    await assert.rejects(importWorldTool(f.world, "marks-fold.mjs", { root: f.pins }), WorldPinMismatch);
    assert.equal(existsSync(marker), false, "the World's code ran");
  } finally { f.done(); }
});

// ── THE OFFICE'S OWN PINS ───────────────────────────────────────────────────

test("the office's World pins are whole: marks-fold and consent, every byte its blob, every closure pinned", () => {
  assert.deepEqual(checkWorldPins(WORLD_PIN_ROOT), []);
  const pins = readPins(WORLD_PIN_ROOT);
  assert.deepEqual([...WORLD_MODULES], ["marks-fold.mjs", "consent.mjs"], "the ruled two, and only those (POS-1078 /a)");
  for (const m of WORLD_MODULES) assert.ok(pins.files[`tools/${m}`], `tools/${m} is not pinned`);
  assert.match(pins.world_commit, /^[0-9a-f]{40}$/);
  // geometry is in the closure (marks-fold and consent both import it): pinned as closure, not as a module
  assert.ok(pins.files["tools/marks-fold.mjs"].closure.includes("tools/geometry.mjs"));
  assert.ok(pins.files["tools/consent.mjs"].closure.includes("tools/geometry.mjs"));
});

test("the office's World pins equal the World at their commit (when the World clone holds that commit)", (t) => {
  const clone = join(ROOT, "world-clone");
  const { world_commit } = readPins(WORLD_PIN_ROOT);
  let have = false;
  try { execFileSync("git", ["-C", clone, "cat-file", "-e", `${world_commit}^{commit}`], { stdio: "ignore" }); have = true; } catch { /* below */ }
  if (!have) return t.skip(`the World clone does not hold the pins' commit ${world_commit.slice(0, 12)} (tools/world-pins.mjs --check --world <a clone that does> holds it)`);
  const worldBlob = (c, p) => { try { return execFileSync("git", ["-C", clone, "rev-parse", `${c}:${p}`]).toString().trim(); } catch { return null; } };
  assert.deepEqual(checkWorldPins(WORLD_PIN_ROOT, { worldBlob }), []);
  // and the closure is the whole closure the World's own imports name, read at that commit
  const files = collectWorld((p) => execFileSync("git", ["-C", clone, "show", `${world_commit}:${p}`]));
  assert.deepEqual(Object.keys(readPins(WORLD_PIN_ROOT).files).sort(), [...files.keys()].sort());
});

test("CONTROL: with the clone equal to the pins, the pinned and the clone's marks-fold fold the same input to the same world", async (t) => {
  const clone = join(ROOT, "world-clone");
  if (!existsSync(join(clone, "tools", "marks-fold.mjs"))) return t.skip("no World clone beside the office");
  // the suite's pins (WORLD_PINS_DIR, world-pins-env.mjs) are the clone's own; the loader must answer the pinned path
  const pinned = await importWorldTool(clone, "marks-fold.mjs");
  const own = await import(pathToFileURL(join(clone, "tools", "marks-fold.mjs")).href);
  assert.notEqual(pinned, own, "two module instances: the comparison is not of one binding with itself");
  const all = own.loadMarks(join(clone, "WORLD", "marks"));
  assert.ok(all.length > 10, `the clone's marks load (${all.length})`);
  // a slice keeps two real folds cheap (the whole clone takes ~10 s a fold); the same slice goes to both
  const marks = all.slice(0, 250);
  const terrain = JSON.parse(readFileSync(join(clone, "WORLD", "skeleton.json"), "utf8"));
  const input = () => ({ marks: structuredClone(marks), terrain, stakes: [] });
  const a = pinned.fold(input()), b = own.fold(input());
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.ok(JSON.stringify(a).length > 10000, "the fold answered a world, not an empty one");
  assert.deepEqual(pinned.loadMarks(join(clone, "WORLD", "marks")).map((m) => m.id), all.map((m) => m.id), "the pinned loader reads the same marks");
});
