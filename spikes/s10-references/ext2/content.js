const variant = new URLSearchParams(location.search).get("v") || "plain";
const host = document.createElement("div");
const root = host.attachShadow({ mode: "open" });
const layer = document.createElement("div");
if (variant === "layer") layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647";
const box = document.createElement("div");
const extra = {
  anim: "animation:enter .18s cubic-bezier(.2,.8,.2,1) both",
  clip: "overflow:hidden;border-radius:16px",
  shadow: "box-shadow:0 24px 60px -16px rgb(0 0 0 / .6)",
  radius: "border-radius:16px",
  overflow: "overflow:hidden",
  framecorner: "border-radius:16px",
  all: "overflow:hidden;border-radius:16px;box-shadow:0 24px 60px -16px rgb(0 0 0 / .6);animation:enter .18s cubic-bezier(.2,.8,.2,1) both;display:flex;flex-direction:column",
}[variant] ?? "";
const style = document.createElement("style");
style.textContent = "@keyframes enter{from{opacity:0;transform:translateY(6px) scale(.98)}to{opacity:1;transform:none}}";
root.append(style);
box.style.cssText = "position:fixed;left:400px;top:100px;width:300px;height:300px;pointer-events:auto;" + extra;
const frame = document.createElement("iframe");
frame.src = chrome.runtime.getURL("panel.html");
frame.style.cssText = "width:100%;height:100%;border:0" + (variant === "framecorner" ? ";border-radius:0 0 16px 16px" : "");
box.append(frame);
(variant === "layer" ? (layer.append(box), root.append(layer)) : root.append(box));
document.documentElement.append(host);
