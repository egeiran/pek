// Content script: (1) asks background to call the daemon, (2) tries a direct fetch as a negative control.
self.pekViaBackground = (req) => chrome.runtime.sendMessage({ type: "daemon-fetch", req });
self.pekDirect = async (token) => {
  try {
    const res = await fetch("http://127.0.0.1:4747/health", { headers: { "X-Pek-Token": token } });
    return { status: res.status };
  } catch (e) {
    return { error: String(e) };
  }
};
window.addEventListener("message", async (e) => {
  if (e.source !== window || e.data?.__s5 !== "run") return;
  const viaBackground = await self.pekViaBackground({ token: e.data.token, path: "/health" });
  const direct = await self.pekDirect(e.data.token);
  window.postMessage({ __s5: "result", viaBackground, direct }, location.origin);
});
