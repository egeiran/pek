// S3: port → repo-root on macOS (plan.md §4.3).
//   node port-to-repo.mjs 3000
// Prints the listening pid(s), the process-tree walk and the resolved git root as JSON.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

function run(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null; // lsof exits 1 when nothing matches; git exits 128 outside a repo
  }
}

function listeningPids(port) {
  const out = run("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]);
  return out ? [...new Set(out.split("\n").map(Number))] : [];
}

function processInfo(pid) {
  const cwdOut = run("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"]);
  const cwd = cwdOut?.split("\n").find((l) => l.startsWith("n"))?.slice(1) ?? null;
  const ppid = Number(run("ps", ["-o", "ppid=", "-p", String(pid)]) ?? 0);
  const command = run("ps", ["-o", "command=", "-p", String(pid)])?.slice(0, 120) ?? null;
  return { pid, ppid, cwd, command };
}

function gitRoot(cwd) {
  return cwd ? run("git", ["-C", cwd, "rev-parse", "--show-toplevel"]) : null;
}

// Walk up from the listening process until a cwd lies inside a git repo.
// (Walking down is not implemented: the listener is the leaf in every case we have seen.)
export function resolvePort(port, { maxDepth = 6 } = {}) {
  const started = performance.now();
  const pids = listeningPids(port);
  const walks = [];
  let repo = null;
  for (const pid of pids) {
    const walk = [];
    for (let p = pid, depth = 0; p > 1 && depth < maxDepth; depth++) {
      const info = processInfo(p);
      const root = gitRoot(info.cwd);
      walk.push({ ...info, gitRoot: root });
      if (root) {
        repo = root;
        break;
      }
      p = info.ppid;
    }
    walks.push(walk);
    if (repo) break;
  }
  return { port, pids, repo, walks, ms: Math.round(performance.now() - started) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] ?? 3000);
  console.log(JSON.stringify(resolvePort(port), null, 2));
}
