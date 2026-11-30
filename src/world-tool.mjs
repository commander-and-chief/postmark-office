// world-tool.mjs — THE OFFICE RUNS ONLY THE WORLD CODE IT PINNED, FOR THE TWO NEXT TO THE STORE (POS-1078 /a).
//
// Ruled by Darko, 2026-11-16 08:19 EST (POS-1078 /a, "Only the store ones"): the
// rule POS-994 /b made for the town ("Every place the office runs town code next
// to a key or the store, it runs a reviewed, pinned copy, and a mismatch stops
// that part by name", 2026-11-15) holds for the World's `marks-fold.mjs` and
// `consent.mjs`, the two the office runs next to the settlement and snapshot
// writes. The other World modules the office reaches are accepted as they are.
//
// ── THE SAME LOADER AS THE TOWN'S ───────────────────────────────────────────
// src/town-tool.mjs's header is the design, and its pieces are reused here: the
// pins are byte-exact copies read at ONE World commit (`tools/world-pins.mjs
// --write`), with every file the two import by a relative path (their closure:
// mark-kind, geometry, claim-instant and the rest), under `src/world-pins/` in
// the World's own layout; `src/world-pins/PINS.json` names the commit and each
// file's blob and closure. `worldTool(world, "marks-fold.mjs")` hashes the
// world's copy of the module and of its whole closure against the pins. Every
// one equal: it returns the PINNED path, which is what loads. Any one different
// or missing: it throws `WorldPinMismatch` naming the file, both blobs and the
// pin's World commit. A copy and not hash-then-load, for the town's reason: the
// clone moves under a running office, and a pinned copy cannot change between
// the check and the load.
//
// `world` is any folder holding the World's `tools/`: the clone's working tree,
// a leased worktree, or a tree materialised at a ref (world-branches.mjs §
// materializeAtRef, which the blessed-engine reads use). What is checked is
// that folder's copy, so a reach keeps reading the World where it read it
// before; only the code that runs is the reviewed one.
//
// ── ONLY AS A LIBRARY ───────────────────────────────────────────────────────
// marks-fold.mjs's own folder is its `ROOT` (join(HERE, "..")): its CLI reads
// and WRITES `ROOT/WORLD/…`, and `snapshotFor` compares WORLD_SNAPSHOT_ROOT with
// it. A pinned copy's ROOT is src/world-pins, so the pinned copy is imported
// for its functions, or run as a child only with every path named and
// `--no-write` (world-branches.mjs § foldedStateAtRef). Nothing in the office
// sets WORLD_SNAPSHOT_ROOT (POS-1078's lane read src/, world2/, tools/, deploy/).
//
// ── A WORLD CHANGE TO A PINNED FILE ─────────────────────────────────────────
// A World PR that changes marks-fold.mjs, consent.mjs or anything in their
// closure rides with an office pin PR in the same train (`tools/world-pins.mjs
// --write --world <checkout> --ref <the World commit>`), reviewed as office
// code. Until the pin moves, a World at the new code stops each pinned step by
// name; it never runs unreviewed.

import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cloneBlob, readPins } from "./town-tool.mjs";

export const WORLD_PIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), "world-pins");

/** The World modules the office pins (POS-1078 /a): the two next to the settlement and snapshot writes. Their closure is pinned with them. */
export const WORLD_MODULES = Object.freeze(["marks-fold.mjs", "consent.mjs"]);

// The office suite's World clone sits at test/clone-pins.json's sha, which moves
// on its own schedule, so its helper writes pins for THAT clone
// (test/helpers/world-pins-env.mjs) and names them here. Nothing on the box sets
// it; a root inside the World folder is refused below.
const pinRoot = () => process.env.WORLD_PINS_DIR || WORLD_PIN_ROOT;

export class WorldPinMismatch extends Error {
  constructor({ file, pinned, found, worldCommit, world }) {
    super(`the World's ${file} is not the copy the office pinned ` +
      `(pinned ${pinned.slice(0, 12)} from world ${String(worldCommit).slice(0, 12)}; ` +
      `${found ? `the World at ${world} holds ${found.slice(0, 12)}` : `the World at ${world} has no such file`}): ` +
      `this step stops. A World change to pinned code rides an office pin PR (tools/world-pins.mjs).`);
    this.name = "WorldPinMismatch";
    this.code = "WORLD_PIN_MISMATCH";
    Object.assign(this, { file, pinned, found, worldCommit, world });
  }
}

export class WorldToolUnpinned extends Error {
  constructor(file, root) {
    super(`${file} is not pinned in ${root}/PINS.json: the office runs no World code next to the store that it has not pinned (POS-1078)`);
    this.name = "WorldToolUnpinned";
    this.code = "WORLD_TOOL_UNPINNED";
    this.file = file;
  }
}

/** Did the World pin stop this (a mismatch, or a module the office never pinned)? */
export const isWorldPinStop = (e) => e?.code === "WORLD_PIN_MISMATCH" || e?.code === "WORLD_TOOL_UNPINNED";

/**
 * The pinned path of the World's `tools/<name>`, after the copy in `world` of it
 * and of its whole closure are found equal to the pins. Throws WorldPinMismatch
 * or WorldToolUnpinned; never returns a path into `world`.
 */
export function worldTool(world, name, { root = pinRoot() } = {}) {
  if (!world) throw new Error(`worldTool(${name}): no World folder was named`);
  const inside = relative(resolve(world), resolve(root));
  if (!inside.startsWith("..") && !isAbsolute(inside)) {
    throw new Error(`worldTool(${name}): the pins (${root}) are inside the World folder (${world}); the office never checks World code against the World's own folder`);
  }
  const pins = readPins(root);
  const rel = name.includes("/") ? name : `tools/${name}`;
  const entry = pins.files[rel];
  if (!entry) throw new WorldToolUnpinned(rel, root);
  for (const file of [rel, ...entry.closure]) {
    const pinned = pins.files[file]?.blob;
    if (!pinned) throw new WorldToolUnpinned(file, root);
    const found = cloneBlob(join(world, file));
    if (found !== pinned) throw new WorldPinMismatch({ file, pinned, found, worldCommit: pins.world_commit, world });
  }
  return join(root, rel);
}

// THE STOP IS SAID BY NAME, WHATEVER THE CALLER DOES NEXT. Some reaches turn any
// failed load into their own "engine unavailable" path (a door's safe read, a
// fail-closed gate). A pin stop is logged here, every time, as the town's
// pinStopHint logs each stop, so the office's log names it in every case; the
// caller then stops that step as it stops for an engine it cannot load.
/** Logs a pin stop's own sentence; anything else is left to its caller. */
export function logWorldPinStop(e) {
  if (isWorldPinStop(e)) console.error(`[world-tool] ${e.message}`);
}

/** The pinned path, as worldTool answers it, with a pin stop logged by name before it is thrown. */
export function worldToolSaid(world, name, opts) {
  try { return worldTool(world, name, opts); } catch (e) { logWorldPinStop(e); throw e; }
}

/** `import()` of the pinned World module, checked as worldTool checks it (a stop is logged by name, then thrown). */
export async function importWorldTool(world, name, opts) {
  return import(pathToFileURL(worldToolSaid(world, name, opts)).href);
}
