// Background: captureVisibleTab → crop with OffscreenCanvas → PNG (base64).
const MARGIN = 24; // CSS px

function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function captureAndCrop(windowId, rect, viewport) {
  const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: "png" });
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  // Device px per CSS px. Measured, not devicePixelRatio, so it survives page zoom.
  const scale = bitmap.width / viewport.width;
  // Margin, clamped to the viewport (CSS px).
  const x0 = Math.max(0, rect.x - MARGIN);
  const y0 = Math.max(0, rect.y - MARGIN);
  const x1 = Math.min(viewport.width, rect.x + rect.width + MARGIN);
  const y1 = Math.min(viewport.height, rect.y + rect.height + MARGIN);
  const sx = Math.round(x0 * scale);
  const sy = Math.round(y0 * scale);
  const sw = Math.round(x1 * scale) - sx;
  const sh = Math.round(y1 * scale) - sy;
  const canvas = new OffscreenCanvas(sw, sh);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh); // 1:1 copy, no resampling
  // Pixel probes for the runner: where the element's top-left border pixel should be.
  const bx = Math.round(rect.x * scale) - sx;
  const by = Math.round(rect.y * scale) - sy;
  const px = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3));
  const hairY = Math.round((rect.y + 60) * scale) - sy;
  const hairX = Math.round((rect.x + 1 + 100) * scale) - sx; // border + left:100px (abs. pos. is relative to the padding box)
  const hairRow = [];
  for (let x = hairX - 4; x <= hairX + 4; x++) hairRow.push(px(x, hairY)[0]);
  const png = await canvas.convertToBlob({ type: "image/png" });
  return {
    capture: { width: bitmap.width, height: bitmap.height },
    viewport,
    scale,
    crop: { sx, sy, width: sw, height: sh },
    probes: {
      borderTopLeft: px(bx, by),
      outsideBorder: bx > 0 && by > 0 ? px(bx - 1, by - 1) : null,
      insideBorder: px(bx + Math.round(scale) + 1, by + Math.round(scale) + 1),
      hairlineRedChannel: hairRow, // R channel across the 0.5px line: one ~0 value = crisp 1 device px
    },
    pngBase64: toBase64(await png.arrayBuffer()),
  };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== "crop") return;
  captureAndCrop(sender.tab.windowId, msg.rect, msg.viewport)
    .then(sendResponse)
    .catch((e) => sendResponse({ error: String(e?.message ?? e) }));
  return true;
});

self.setZoom = async (factor) => {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  await chrome.tabs.setZoom(tab.id, factor);
};
