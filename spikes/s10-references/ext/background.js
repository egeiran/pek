const log = [];
self.s10log = log;
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === "panel-loaded") { log.push({ panelLoaded: sender.tab?.url ?? sender.url, frameUrl: sender.url }); reply(true); return; }
  if (msg.type === "styles") { log.push({ styles: msg.data }); reply(true); return; }
  if (msg.type === "stream-from-click") {
    chrome.tabCapture.getMediaStreamId({ targetTabId: sender.tab.id }).then(
      (id) => { log.push({ streamFromClick: "ok", id: !!id }); reply({ ok: true, id }); },
      (e) => { log.push({ streamFromClick: "error", message: String(e?.message ?? e) }); reply({ ok: false, message: String(e?.message ?? e) }); },
    );
    return true;
  }
  if (msg.type === "frames") { log.push({ frames: msg.data }); reply(true); return; }
});
self.tryStream = async (tabId) => {
  try { const id = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }); return { ok: true, id }; }
  catch (e) { return { ok: false, message: String(e?.message ?? e) }; }
};
self.recordFrames = async (tabId, n, intervalMs) => {
  const id = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  if (!(await chrome.offscreen.hasDocument())) {
    await chrome.offscreen.createDocument({ url: "offscreen.html", reasons: ["USER_MEDIA"], justification: "spike" });
  }
  return await chrome.runtime.sendMessage({ type: "record", id, n, intervalMs });
};
self.captureRate = async (windowId, n) => {
  const t0 = performance.now(); let ok = 0; let err = "";
  for (let i = 0; i < n; i++) { try { await chrome.tabs.captureVisibleTab(windowId, { format: "png" }); ok++; } catch (e) { err = String(e?.message ?? e); } }
  return { ok, ms: Math.round(performance.now() - t0), err };
};
