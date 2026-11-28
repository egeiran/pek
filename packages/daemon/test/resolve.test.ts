import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { localPort, PortResolver, type ResolverDeps } from "../src/resolve.js";
import { cleanupAll, tempDir, tempRepo } from "./helpers.js";

afterEach(cleanupAll);

describe("localPort", () => {
  it("accepts local dev origins only", () => {
    expect(localPort("http://localhost:3000")).toBe(3000);
    expect(localPort("http://127.0.0.1:5173")).toBe(5173);
    expect(localPort("http://[::1]:8080")).toBe(8080);
    expect(localPort("http://app.localhost:3001")).toBe(3001);
    expect(localPort("http://localhost")).toBe(80);
    expect(localPort("https://localhost")).toBe(443);
    expect(localPort("https://example.com")).toBeNull();
    expect(localPort("http://localhost.evil.com:3000")).toBeNull();
    expect(localPort("file:///etc/passwd")).toBeNull();
    expect(localPort("not a url")).toBeNull();
  });
});

describe("PortResolver with fake processes", () => {
  function deps(overrides: Partial<ResolverDeps> & { tree: Record<number, { ppid: number; cwd: string }>; listeners: Record<number, number[]> }) {
    let now = 0;
    const calls: string[] = [];
    const d: ResolverDeps & { calls: string[]; advance(ms: number): void } = {
      calls,
      advance: (ms) => (now += ms),
      now: () => now,
      repoRoot: (dir) => (dir.startsWith("/repo") ? "/repo" : null),
      run: async (cmd, args) => {
        calls.push(`${cmd} ${args.join(" ")}`);
        if (cmd === "lsof" && args[0] === "-nP") {
          const port = Number(args[1]?.split(":")[1]);
          return overrides.listeners[port]?.join("\n") ?? null;
        }
        if (cmd === "lsof") return `p${args[2]}\nfcwd\nn${overrides.tree[Number(args[2])]?.cwd ?? ""}`;
        if (cmd === "ps") return String(overrides.tree[Number(args[3])]?.ppid ?? 0);
        return null;
      },
      ...overrides,
    };
    return d;
  }

  it("walks up past a listener with cwd / to the first cwd inside a repo", async () => {
    const d = deps({ listeners: { 3000: [300] }, tree: { 300: { ppid: 200, cwd: "/" }, 200: { ppid: 100, cwd: "/repo/apps/web" }, 100: { ppid: 1, cwd: "/elsewhere" } } });
    expect(await new PortResolver(d).resolve("http://localhost:3000")).toBe("/repo");
  });

  it("does not walk past a listener whose cwd is a real folder outside any repo", async () => {
    const d = deps({ listeners: { 3000: [300] }, tree: { 300: { ppid: 100, cwd: "/tmp/site" }, 100: { ppid: 1, cwd: "/repo" } } });
    expect(await new PortResolver(d).resolve("http://localhost:3000")).toBeNull();
  });

  it("caches hits for 30 s and misses for 2 s", async () => {
    const d = deps({ listeners: { 3000: [300] }, tree: { 300: { ppid: 1, cwd: "/repo" } } });
    const resolver = new PortResolver(d);
    await resolver.resolve("http://localhost:3000");
    const after = d.calls.length;
    d.advance(29_000);
    await resolver.resolve("http://localhost:3000");
    expect(d.calls.length).toBe(after);
    d.advance(2_000);
    await resolver.resolve("http://localhost:3000");
    expect(d.calls.length).toBeGreaterThan(after);

    expect(await resolver.resolve("http://localhost:4000")).toBeNull();
    const missCalls = d.calls.length;
    d.advance(1_000);
    await resolver.resolve("http://localhost:4000");
    expect(d.calls.length).toBe(missCalls);
    d.advance(1_500);
    await resolver.resolve("http://localhost:4000");
    expect(d.calls.length).toBeGreaterThan(missCalls);
  });

  it("never looks up processes for non-local origins", async () => {
    const d = deps({ listeners: {}, tree: {} });
    expect(await new PortResolver(d).resolve("https://example.com")).toBeNull();
    expect(d.calls).toEqual([]);
  });
});

describe.runIf(process.platform === "darwin" || process.platform === "linux")("PortResolver with a real server (lsof)", () => {
  it("resolves the port of a server started in a subfolder of a repo", async () => {
    const repo = tempRepo();
    const app = join(repo, "apps", "web");
    mkdirSync(app, { recursive: true });
    const child = spawn(process.execPath, ["-e", "const s=require('http').createServer(()=>{}).listen(0,'127.0.0.1',()=>console.log(s.address().port))"], {
      cwd: app,
      stdio: ["ignore", "pipe", "inherit"],
    });
    try {
      const port = await new Promise<number>((resolve) => child.stdout.once("data", (chunk: Buffer) => resolve(Number(chunk.toString().trim()))));
      expect(await new PortResolver().resolve(`http://localhost:${port}`)).toBe(repo);
    } finally {
      child.kill();
    }
  });

  it("returns null for a server outside any repo", async () => {
    const dir = tempDir();
    const child = spawn(process.execPath, ["-e", "const s=require('http').createServer(()=>{}).listen(0,'127.0.0.1',()=>console.log(s.address().port))"], {
      cwd: dir,
      stdio: ["ignore", "pipe", "inherit"],
    });
    try {
      const port = await new Promise<number>((resolve) => child.stdout.once("data", (chunk: Buffer) => resolve(Number(chunk.toString().trim()))));
      expect(await new PortResolver().resolve(`http://127.0.0.1:${port}`)).toBeNull();
    } finally {
      child.kill();
    }
  });
});

describe("~/.pek/config.json origins", () => {
  it("maps configured origins to their repo root and ignores junk", async () => {
    const { writeFileSync } = await import("node:fs");
    const home = tempDir();
    const repo = tempRepo();
    const config = join(home, "config.json");
    const resolver = new PortResolver({ run: async () => null, repoRoot: (dir) => (dir.startsWith(repo) ? repo : null), now: () => 0 }, config);
    expect(await resolver.resolve("https://preview.example")).toBeNull(); // no file yet
    writeFileSync(config, JSON.stringify({ origins: { "https://preview.example/": repo, "http://localhost:3100": join(repo, "sub"), bad: 1 } }));
    expect(await resolver.resolve("https://preview.example")).toBe(repo);
    expect(await resolver.resolve("http://localhost:3100")).toBe(repo);
    expect(await resolver.resolve("https://other.example")).toBeNull();
    writeFileSync(config, "{ not json");
    expect(await resolver.resolve("https://preview.example")).toBeNull();
  });
});
