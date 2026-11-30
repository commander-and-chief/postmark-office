#!/usr/bin/env node
// world-pins.mjs — WRITE OR CHECK THE OFFICE'S PINNED COPIES OF WORLD CODE (POS-1078 /a).
//
//   node tools/world-pins.mjs --write --world <world checkout> --ref <world commit>
//   node tools/world-pins.mjs --check [--world <world checkout>]
//
// The World twin of tools/town-pins.mjs, for the two World modules the office
// runs next to the settlement and snapshot writes (src/world-tool.mjs §
// WORLD_MODULES: marks-fold.mjs and consent.mjs; Darko, POS-1078 /a, "Only the
// store ones"). The closure walk is the town tool's own (§ collect), so the
// town's pins and the World's follow one closure rule.
//
// --write  reads each module, and every file it imports by a relative path (its
//          closure, followed to the end), from the World repo AT <ref> (`git show
//          <ref>:<path>`, never the working tree), and writes them byte for byte
//          under src/world-pins/ in the World's own layout, with PINS.json naming
//          the commit, each file's blob and closure. Files a previous pin held and
//          this one does not are named, not deleted: remove them in the same PR.
// --check  every pinned file's bytes hash to the blob PINS.json names, each
//          closure is complete, and every module is pinned. With --world, also
//          every blob equals the World repo's at PINS.json's commit. Exit 0
//          green, 1 a named difference.
//
// The pin moves only in an office PR, reviewed as office code; a World PR that
// changes a pinned file rides with that PR in the same train (deploy/DEPLOY.md
// § The office runs only the World code it pinned).

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gitBlobSha } from "../src/town-tool.mjs";
import { WORLD_MODULES, WORLD_PIN_ROOT } from "../src/world-tool.mjs";
import { closureOf, collect } from "./town-pins.mjs";

export { WORLD_MODULES };

/** { path: { bytes, deps } } for the World modules and their closures, read by `read(path)`. */
export const collectWorld = (read, modules = WORLD_MODULES) => collect(read, modules);

export function worldManifest(files, { worldCommit, readAt }) {
  const out = { world_repo: "postmark-town/postmark-world", world_commit: worldCommit, read_at: readAt, files: {} };
  for (const p of [...files.keys()].sort()) {
    out.files[p] = { blob: gitBlobSha(files.get(p).bytes), closure: [...closureOf(files, p)].sort() };
  }
  return out;
}

function listPinned(root) {
  const out = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n !== "PINS.json") out.push(relative(root, p).split(sep).join("/"));
    }
  };
  if (existsSync(root)) walk(root);
  return out.sort();
}

/** Problems with the World pins at `root`, as sentences. Empty is green. `complete`: every WORLD_MODULE must be pinned. */
export function checkWorldPins(root = WORLD_PIN_ROOT, { worldBlob, complete = true } = {}) {
  const problems = [];
  const pins = JSON.parse(readFileSync(join(root, "PINS.json"), "utf8"));
  if (!/^[0-9a-f]{40}$/.test(String(pins.world_commit ?? ""))) problems.push(`PINS.json names no World commit (world_commit ${JSON.stringify(pins.world_commit ?? null)})`);
  for (const [p, e] of Object.entries(pins.files)) {
    const at = join(root, p);
    if (!existsSync(at)) { problems.push(`${p}: named in PINS.json, no file`); continue; }
    const blob = gitBlobSha(readFileSync(at));
    if (blob !== e.blob) problems.push(`${p}: the file is ${blob.slice(0, 12)}, PINS.json says ${e.blob.slice(0, 12)}`);
    for (const c of e.closure) if (!pins.files[c]) problems.push(`${p}: imports ${c}, which is not pinned`);
    if (worldBlob) {
      const w = worldBlob(pins.world_commit, p);
      if (w !== e.blob) problems.push(`${p}: the World at ${String(pins.world_commit).slice(0, 12)} holds ${w ? w.slice(0, 12) : "no such file"}, the pin ${e.blob.slice(0, 12)}`);
    }
  }
  for (const p of listPinned(root)) if (!pins.files[p]) problems.push(`${p}: a file under the pins that PINS.json does not name`);
  if (complete) for (const m of WORLD_MODULES) if (!pins.files[`tools/${m}`]) problems.push(`tools/${m}: in WORLD_MODULES, not pinned`);
  return problems;
}

async function main(argv) {
  const arg = (n) => { const i = argv.indexOf(n); return i === -1 ? null : argv[i + 1]; };
  const git = (world, args) => execFileSync("git", ["-C", world, ...args], { maxBuffer: 1 << 26 });
  const root = WORLD_PIN_ROOT;
  if (argv.includes("--write")) {
    const world = arg("--world"), ref = arg("--ref");
    if (!world || !ref) { console.error("usage: world-pins.mjs --write --world <world checkout> --ref <world commit>"); return 2; }
    const commit = git(world, ["rev-parse", "--verify", `${ref}^{commit}`]).toString().trim();
    const files = collectWorld((p) => git(world, ["show", `${commit}:${p}`]));
    const before = listPinned(root);
    for (const [p, { bytes }] of files) {
      mkdirSync(dirname(join(root, p)), { recursive: true });
      writeFileSync(join(root, p), bytes);
    }
    writeFileSync(join(root, "PINS.json"), JSON.stringify(worldManifest(files, { worldCommit: commit, readAt: new Date().toISOString() }), null, 2) + "\n");
    console.log(`pinned ${files.size} files from world ${commit.slice(0, 12)} into ${relative(process.cwd(), root) || root}`);
    const stale = before.filter((p) => !files.has(p));
    if (stale.length) console.log(`no longer pinned (remove them in this PR): ${stale.join(", ")}`);
    return 0;
  }
  if (argv.includes("--check")) {
    const world = arg("--world");
    const worldBlob = world ? (commit, p) => {
      try { return git(world, ["rev-parse", `${commit}:${p}`]).toString().trim(); } catch { return null; }
    } : undefined;
    const problems = checkWorldPins(root, { worldBlob });
    for (const p of problems) console.error(`world-pins: ${p}`);
    if (problems.length) return 1;
    const pins = JSON.parse(readFileSync(join(root, "PINS.json"), "utf8"));
    console.log(`world-pins: ${Object.keys(pins.files).length} files green at world ${pins.world_commit.slice(0, 12)}${world ? " (and equal to the World's)" : ""}`);
    return 0;
  }
  console.error("usage: world-pins.mjs --write --world <world checkout> --ref <world commit> | --check [--world <world checkout>]");
  return 2;
}

// The junction lesson (test/cli-guard.test.mjs): compare real paths, so the entry fires through a link too.
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url)); }
})();
if (isMain) process.exit(await main(process.argv.slice(2)));
