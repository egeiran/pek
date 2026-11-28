self.tryCapture = async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    return { ok: true, length: url.length };
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e) };
  }
};
