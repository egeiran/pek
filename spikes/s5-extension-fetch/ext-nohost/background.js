// Background: all daemon fetches go through here (CLAUDE.md rule).
const DAEMON = "http://127.0.0.1:4747";

async function daemonFetch({ token, path = "/health", method = "GET", body }) {
  const headers = {};
  if (token) headers["X-Pek-Token"] = token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  try {
    const res = await fetch(DAEMON + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: await res.json().catch(() => null) };
  } catch (e) {
    return { error: String(e) };
  }
}
self.daemonFetch = daemonFetch; // exposed for the test runner

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "daemon-fetch") {
    daemonFetch(msg.req).then(sendResponse);
    return true; // async response
  }
});
