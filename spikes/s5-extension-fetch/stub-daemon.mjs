// Stub of the daemon for S5. Listens only on 127.0.0.1:4747, sends NO CORS headers,
// requires X-Pek-Token, and logs every request (method, path, Origin, preflight).
import { createServer } from "node:http";

export function startStub({ token, port = 4747, log = [] } = {}) {
  const server = createServer((req, res) => {
    const entry = {
      method: req.method,
      path: req.url,
      origin: req.headers.origin ?? null,
      host: req.headers.host,
      hasToken: req.headers["x-pek-token"] === token,
      acrMethod: req.headers["access-control-request-method"] ?? null,
      acrHeaders: req.headers["access-control-request-headers"] ?? null,
      lnaPreflight: req.headers["access-control-request-private-network"] ?? req.headers["access-control-request-local-network"] ?? null,
    };
    log.push(entry);
    if (req.method === "OPTIONS") {
      res.writeHead(204); // deliberately no Access-Control-* headers
      return res.end();
    }
    if (!entry.hasToken) {
      res.writeHead(401, { "content-type": "application/json" });
      return res.end(JSON.stringify({ ok: false, error: "missing or wrong X-Pek-Token" }));
    }
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, version: "s5-stub", echo: body ? JSON.parse(body) : null }));
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, log })));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const token = process.argv[2] ?? "s5-test-token";
  const log = [];
  await startStub({ token, log });
  console.log(`stub daemon on http://127.0.0.1:4747, token=${token}`);
  setInterval(() => { while (log.length) console.log(JSON.stringify(log.shift())); }, 200);
}
