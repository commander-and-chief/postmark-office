// world-pins-fixture.mjs — A FIXTURE WORLD THE OFFICE HAS "REVIEWED" (POS-1078).
//
//   import { pinFixtureWorld } from "./helpers/world-pins-fixture.mjs";
//   pinFixtureWorld(repo);          // after the fixture's commit, before the office runs over it
//
// The office runs only the World code it pinned (src/world-tool.mjs): marks-fold.mjs and consent.mjs with their closure,
// under the at rule. A test that runs the office over a fixture World of its own (a stub engine, an engine at another
// commit, or no engine at all) stands for a World the office HAS reviewed, so it pins that World, as a real pin PR would.
// The pins' World commit becomes <ref>'s (default HEAD), so the fixture's commits up to it run their own code (the at rule's
// first branch). The modules the fixture HOLDS are pinned from its own bytes at <ref>; the modules it lacks keep the entries
// of the pins already in force (the suite's, from world-pins-env.mjs, or the office's own), so a World that carries the
// real engine still matches them where a test runs one beside the fixture. A folder that is not a git repository is pinned
// from its files, as a folder. WORLD_PINS_DIR names the result for this process and every child that inherits its env.
//
// Nothing here loosens the rule: a fixture that changes its engine after pinning stops by name, as a real World would.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tempDir } from "./temp-dir.mjs";
import { WORLD_MODULES, WORLD_PIN_ROOT } from "../../src/world-tool.mjs";
import { collectWorld, worldManifest } from "../../tools/world-pins.mjs";

/** Pins the World in `repo` at <ref> (or its files, when it is no git repository); sets env.WORLD_PINS_DIR; returns the folder. */
export function pinFixtureWorld(repo, { ref = "HEAD", env = process.env } = {}) {
  let sha = null;
  try { sha = execFileSync("git", ["-C", repo, "rev-parse", "--verify", "-q", `${ref}^{commit}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null; }
  catch { sha = null; }
  const held = (p) => (sha
    ? (() => { try { execFileSync("git", ["-C", repo, "cat-file", "-e", `${sha}:${p}`], { stdio: "ignore" }); return true; } catch { return false; } })()
    : existsSync(join(repo, p)));
  const read = sha ? (p) => execFileSync("git", ["-C", repo, "show", `${sha}:${p}`], { maxBuffer: 1 << 26 }) : (p) => readFileSync(join(repo, p));
  const own = WORLD_MODULES.filter((m) => held(`tools/${m}`));
  const files = collectWorld(read, own);
  // the modules the fixture lacks: the pins in force, with their closures, where the fixture's own files do not stand
  const base = env.WORLD_PINS_DIR || WORLD_PIN_ROOT;
  const lacking = WORLD_MODULES.filter((m) => !own.includes(m));
  if (lacking.length && existsSync(join(base, "PINS.json"))) {
    const basePins = JSON.parse(readFileSync(join(base, "PINS.json"), "utf8"));
    const fromBase = collectWorld((p) => readFileSync(join(base, p)), lacking.filter((m) => basePins.files[`tools/${m}`]));
    for (const [p, v] of fromBase) if (!files.has(p)) files.set(p, v);
  }
  const dir = tempDir("fixture-world-pins-");
  for (const [p, { bytes }] of files) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), bytes); }
  writeFileSync(join(dir, "PINS.json"), JSON.stringify(worldManifest(files, { worldCommit: sha ?? "0".repeat(40), readAt: new Date(0).toISOString() }), null, 2));
  env.WORLD_PINS_DIR = dir;
  return dir;
}
