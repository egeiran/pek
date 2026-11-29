// (c) does getComputedStyle enumerate custom properties?
const el = document.querySelector("#probe");
if (el) {
  const cs = getComputedStyle(el);
  const custom = []; for (let i = 0; i < cs.length; i++) if (cs[i].startsWith("--")) custom.push(cs[i]);
  chrome.runtime.sendMessage({ type: "styles", data: { count: cs.length, custom, direct: cs.getPropertyValue("--brand").trim() } });
}
// (b) iframe of a web-accessible extension page inside a shadow root
const host = document.createElement("div"); host.id = "s10-host";
const root = host.attachShadow({ mode: "open" });
const frame = document.createElement("iframe");
frame.src = chrome.runtime.getURL("panel.html");
frame.style.cssText = "position:fixed;right:10px;bottom:10px;width:200px;height:100px;border:0;z-index:2147483647";
root.append(frame); document.documentElement.append(host);
frame.addEventListener("load", () => document.documentElement.dataset.s10FrameLoad = "1");
// (a) tabCapture from a page click
window.addEventListener("click", (e) => {
  if (!e.altKey || !e.shiftKey) return;
  e.preventDefault(); e.stopPropagation();
  chrome.runtime.sendMessage({ type: "stream-from-click" }).then((r) => document.documentElement.dataset.s10Stream = JSON.stringify(r));
}, true);
// page-script readability of the iframe
document.documentElement.dataset.s10ContentRan = "1";
