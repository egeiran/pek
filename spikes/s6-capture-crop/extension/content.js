// Content script: measure the element in CSS px (viewport-relative) and ask background to capture + crop.
async function cropElement(selector) {
  const el = document.querySelector(selector);
  el.scrollIntoView({ block: "center" });
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const r = el.getBoundingClientRect();
  const viewport = {
    width: window.innerWidth,
    height: window.innerHeight,
    clientWidth: document.documentElement.clientWidth,
    dpr: window.devicePixelRatio,
    scrollY: window.scrollY,
  };
  const rect = { x: r.x, y: r.y, width: r.width, height: r.height };
  return chrome.runtime.sendMessage({ type: "crop", rect, viewport });
}

window.addEventListener("message", async (e) => {
  if (e.source !== window || e.data?.__s6 !== "crop") return;
  const result = await cropElement(e.data.selector);
  window.postMessage({ __s6: "result", result }, location.origin);
});
