// world-pin-reaches.test.mjs — every row-1 reach of marks-fold and consent runs the office's pinned copy (POS-1078 /a).
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/world-pin-reaches.test.mjs
//
// LAW (POS-994 /b, Darko 2026-11-15, extended to the World's marks-fold and consent by POS-1078 /a, 2026-11-16, "Only the
// store ones"): "Every place the office runs town code next to a key or the store, it runs a reviewed, pinned copy, and a
// mismatch stops that part by name."
//
// THE FALSIFIER. A fixture World (the suite clone's own tools/, its skeleton and its creature law, committed and blessed as
// settlement/S1) is driven through every reach (test/helpers/world-pin-probe.mjs, one child per state). Then ONE BYTE is
// added, committed and blessed: to marks-fold.mjs, to geometry.mjs (in both modules' closure), and to consent.mjs. Each
// reach must stop naming that file; the fail-closed reaches (the parcel room's money gate, the creature law) must answer
// "off" AND log the stop by name. The reaches before POS-1078 loaded the World's own copy and ran on: every row below is
// red on that code (the flip in POS-1078's PR).
//
// THE CONTROL. At S1 (the World equal to the pins) every reach runs as before, and none logs a stop.

import test, { before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { materializeAtRef } from "../src/world-branches.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CLONE = join(ROOT, "world-clone");
const PROBE = join(ROOT, "test", "helpers", "world-pin-probe.mjs");
const LAW = '"a mismatch stops that part by name" (POS-994 /b; POS-1078 /a: marks-fold and consent)';
const HAVE = existsSync(join(CLONE, ".git"));

const ENV = { ...process.env, GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@invalid", GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@invalid" };
const git = (dir, args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env: ENV, stdio: ["ignore", "pipe", "pipe"] });

// The reaches, by what they load: the marks-fold ones stop on all three changes (consent and geometry are in marks-fold's
// closure); the stance read loads consent only, so a marks-fold change leaves it running (a discriminating row).
const MARKS_FOLD = ["storeFold", "forecast", "parcelDial", "sparkPlace", "hydrate", "leave"];
const FAIL_CLOSED = ["parcelLaw", "creatures"];   // answer "off" and log the stop by name

const states = {};
before(async () => {
  if (!HAVE) return;
  const base = tempDir("world-pin-reaches-");
  const world = join(base, "world");
  mkdirSync(world, { recursive: true });
  git(world, ["init", "-q", "-b", "main"]);
  git(world, ["config", "core.autocrlf", "false"]);
  // the clone's own bytes at HEAD, read from git (the suite clone is sparse), so S1 equals the suite's pins
  const tools = materializeAtRef(CLONE, "HEAD", "tools");
  cpSync(join(tools, "tools"), join(world, "tools"), { recursive: true });
  const put = (p, bytes) => { mkdirSync(dirname(join(world, p)), { recursive: true }); writeFileSync(join(world, p), bytes); };
  for (const p of ["WORLD/skeleton.json", "WORLD/marks/let-there-be-light/mark.md"]) put(p, execFileSync("git", ["-C", CLONE, "show", `HEAD:${p}`]));
  git(world, ["add", "-A"]);
  git(world, ["commit", "-q", "-m", "the world"]);
  const lawDir = String(readFileSync(join(world, "tools", "creatures.mjs"), "utf8").match(/CREATURE_LAW_DIR = "([^"]+)"/)?.[1] ?? "");
  assert.ok(lawDir, "the clone's creatures.mjs names its law folder");
  cpSync(join(materializeAtRef(CLONE, "HEAD", lawDir), lawDir), join(world, lawDir), { recursive: true });
  git(world, ["add", "-A"]);
  git(world, ["commit", "-q", "-m", "the creature law"]);   // a second commit over WORLD/marks: the hydrate's history gate
  let n = 0;
  const bless = () => { n += 1; git(world, ["tag", "-a", `settlement/S${n}`, "-m", `S${n}`]); };
  bless();

  const probe = (label) => {
    const r = spawnSync(process.execPath, [PROBE, world], { cwd: ROOT, encoding: "utf8", env: { ...process.env, WORLD_CLONE: world }, timeout: 400000 });
    const last = String(r.stdout).trim().split("\n").pop();
    try { states[label] = JSON.parse(last); } catch { states[label] = { probeFailed: `${r.status} ${String(r.stderr).slice(-600)}` }; }
    git(world, ["switch", "-f", "-q", "main"]);   // a leave that ran parked the World on its draft branch
  };
  probe("S1");
  // One byte added to each file in turn, committed and blessed; the file before is put back, so each state differs from the
  // pins in that one file only.
  const FILES = ["tools/marks-fold.mjs", "tools/geometry.mjs", "tools/consent.mjs"];
  const pristine = Object.fromEntries(FILES.map((p) => [p, readFileSync(join(world, p))]));
  for (const file of FILES) {
    for (const p of FILES) writeFileSync(join(world, p), p === file ? Buffer.concat([pristine[p], Buffer.from(" ")]) : pristine[p]);
    git(world, ["add", "--", ...FILES]);
    git(world, ["commit", "-q", "-m", `one byte in ${file}`]);
    bless();
    probe(file);
  }
});

const skipUnless = (t) => { if (!HAVE) { t.skip("no World clone beside the office"); return true; } return false; };

test("CONTROL: the World equal to the pins, every reach runs as before and none logs a stop", (t) => {
  if (skipUnless(t)) return;
  const s = states.S1;
  for (const [label, st] of Object.entries(states)) t.diagnostic(`${label}: ${JSON.stringify(st)}`);
  assert.ok(!s.probeFailed, `the probe ran: ${s.probeFailed}`);
  for (const r of [...MARKS_FOLD, ...FAIL_CLOSED, "stance"]) {
    assert.equal(s[r]?.outcome, "ran", `${r} ran at S1: ${JSON.stringify(s[r])}`);
    assert.equal(s[r]?.logged, undefined, `${r} logged no stop at S1`);
  }
  assert.equal(s.parcelLaw.live, true, "the money gate is live at a World equal to the pins (the arm the stop turns off)");
  assert.ok(s.creatures.afforded > 0, `the creature law reads its afforded actions at S1 (${s.creatures.afforded})`);
  assert.equal(s.stance.order, "function", "the stance read gets consent's firstCoverOrder at S1");
  assert.ok(s.forecast.marks > 0, "the forecast's fold folded the fixture's marks");
  assert.equal(s.parcelDial.dial, 25, "the parcel dial is the engine's PARCEL_EXTENT_M");
  assert.equal(s.hydrate.gate, null, "the hydrate passed its world-tools gate");
  assert.equal(s.wroteUnderPins, false, "nothing was written under the pins");
});

for (const file of ["tools/marks-fold.mjs", "tools/geometry.mjs", "tools/consent.mjs"]) {
  for (const reach of MARKS_FOLD) {
    test(`FALSIFIER: one byte in the World's ${file} stops ${reach}, naming ${file}`, (t) => {
      if (skipUnless(t)) return;
      const s = states[file];
      assert.ok(!s.probeFailed, `the probe ran: ${s.probeFailed}`);
      assert.equal(s[reach]?.outcome, `stop:${file}`, `${LAW}: ${reach} answered ${JSON.stringify(s[reach])}`);
    });
  }
  for (const reach of FAIL_CLOSED) {
    test(`FALSIFIER: one byte in the World's ${file} turns ${reach} off and logs the stop naming ${file}`, (t) => {
      if (skipUnless(t)) return;
      const s = states[file];
      assert.equal(s[reach]?.logged, file, `${LAW}: ${reach} answered ${JSON.stringify(s[reach])}`);
      if (reach === "parcelLaw") assert.equal(s.parcelLaw.live, false, "no room is sold on an unreviewed engine");
      if (reach === "creatures") assert.equal(s.creatures.afforded, null, "every afforded action refused (fail closed)");
    });
  }
  test(`FALSIFIER: the stance read (consent) ${file === "tools/marks-fold.mjs" ? "RUNS on a marks-fold change, which is outside consent's closure" : `stops on ${file}`}`, (t) => {
    if (skipUnless(t)) return;
    const s = states[file];
    if (file === "tools/marks-fold.mjs") assert.equal(s.stance?.outcome, "ran", `consent does not import marks-fold: ${JSON.stringify(s.stance)}`);
    else assert.equal(s.stance?.outcome, `stop:${file}`, `${LAW}: stance answered ${JSON.stringify(s.stance)}`);
  });
  test(`nothing is written under the pins when ${file} differs`, (t) => {
    if (skipUnless(t)) return;
    assert.equal(states[file].wroteUnderPins, false);
  });
}
