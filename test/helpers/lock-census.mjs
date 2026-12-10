// lock-census.mjs — POS-1468 MEASUREMENT ONLY. Reverted before the fix lands.
//
// Records every flock a suite process takes by argv (`/usr/bin/flock … <path>
// <cmd…>`, the form src/town-lock.mjs, tools/dev-rehearsal.mjs,
// tools/post-award-plan.mjs and tools/convert-idea-marks.mjs use), so the shard
// artifact says which test files take which lock, when they asked, when they got
// it and when they let go. Loaded through test/helpers/town-pins-env.mjs (so it
// rides NODE_OPTIONS into every process of a shard). It acts only on linux and
// only inside a CI shard (POSTMARK_SPARSE_MISSES names the file's own out path);
// anywhere else it does nothing.
//
// Not seen: a shell's fd-form flock (`flock -w 300 9` under `9>$LOCK`) in
// deploy/*.sh. Those default to /srv/postmark-office/town.lock, which a runner
// can't create, so a test that runs them names its own TOWN_LOCK.

import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { appendFileSync, mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";

const VALUED = new Set(["-w", "--wait", "--timeout", "-E", "--conflict-exit-code"]);

// [opts…, lock, cmd…] → where the lock is, and whether a command follows it.
export function parseFlock(args) {
  for (let i = 0; i < args.length; i++) {
    const a = String(args[i]);
    if (VALUED.has(a)) { i++; continue; }
    if (a === "-c" || a === "--command") return null;
    if (a.startsWith("-")) continue;
    return { at: i, lock: a, shared: args.slice(0, i).some((o) => o === "-s" || o === "--shared"), cmd: args.slice(i + 1) };
  }
  return null;
}

// The command form gets a one-line marker run UNDER the lock, before the
// command: `sh -c 'printf … >> census; exec "$@"' census <cmd…>`. exec keeps the
// command's pid, stdin and stdout exactly as they were.
export function markArgs(args, parsed, id, file) {
  if (!parsed.cmd.length || parsed.cmd[0] === "-c" || parsed.cmd[0] === "--command") return args;
  const script = `printf '{"id":"${id}","got":%s}\\n' "$(date +%s%3N)" >> '${file}'; exec "$@"`;
  return [...args.slice(0, parsed.at + 1), "/bin/sh", "-c", script, "census", ...parsed.cmd];
}

// Only suite-shard.mjs's per-file shape, <out>/sparse/<file>.txt: the shard
// runner itself carries sparse-guard's root name (<tmp>/sparse-misses-<pid>.txt)
// and is left alone. A census that can't write never breaks a run.
const misses = process.env.POSTMARK_SPARSE_MISSES;
let dir = null;
if (process.platform === "linux" && misses && basename(dirname(misses)) === "sparse" && !globalThis.__lockCensus) {
  try { dir = join(dirname(dirname(misses)), "locks"); mkdirSync(dir, { recursive: true }); } catch { dir = null; }
}
if (dir) {
  globalThis.__lockCensus = true;
  const out = join(dir, basename(misses).replace(/\.txt$/, ".jsonl"));
  const role = basename(process.argv[1] ?? "?");
  let n = 0;
  const put = (o) => { try { appendFileSync(out, JSON.stringify(o) + "\n"); } catch { /* the census never breaks a run */ } };
  const isFlock = (f) => f === "/usr/bin/flock" || f === "flock";
  const begin = (file, args) => {
    if (!isFlock(file) || !Array.isArray(args)) return null;
    const p = parseFlock(args);
    if (!p) return null;
    const id = `${process.pid}-${++n}`;
    put({ id, ask: Date.now(), pid: process.pid, role, lock: p.lock, shared: p.shared, cmd: p.cmd.slice(0, 3).map((c) => basename(String(c))).join(" ") });
    return { id, args: markArgs(args, p, id, out) };
  };
  const end = (id, rc) => put({ id, end: Date.now(), rc });

  const { spawn, execFile, spawnSync, execFileSync } = childProcess;
  childProcess.spawn = function (file, args, ...rest) {
    const b = begin(file, args);
    if (!b) return spawn.call(this, file, args, ...rest);
    const child = spawn.call(this, file, b.args, ...rest);
    child.on("exit", (code, sig) => end(b.id, code ?? sig));
    return child;
  };
  childProcess.execFile = function (file, args, ...rest) {
    const b = begin(file, args);
    if (!b) return execFile.call(this, file, args, ...rest);
    const child = execFile.call(this, file, b.args, ...rest);
    child.on("exit", (code, sig) => end(b.id, code ?? sig));
    return child;
  };
  childProcess.spawnSync = function (file, args, ...rest) {
    const b = begin(file, args);
    if (!b) return spawnSync.call(this, file, args, ...rest);
    const r = spawnSync.call(this, file, b.args, ...rest);
    end(b.id, r.status ?? r.signal);
    return r;
  };
  childProcess.execFileSync = function (file, args, ...rest) {
    const b = begin(file, args);
    if (!b) return execFileSync.call(this, file, args, ...rest);
    try { const r = execFileSync.call(this, file, b.args, ...rest); end(b.id, 0); return r; }
    catch (e) { end(b.id, e.status ?? e.signal); throw e; }
  };
  syncBuiltinESMExports();
}
