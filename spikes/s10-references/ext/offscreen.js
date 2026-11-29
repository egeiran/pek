chrome.runtime.onMessage.addListener((msg, _s, reply) => {
  if (msg.type !== "record") return;
  (async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: msg.id, maxFrameRate: 30 } } });
    const [track] = stream.getVideoTracks();
    const capture = new ImageCapture(track);
    const times = []; const sizes = [];
    const t0 = performance.now();
    for (let i = 0; i < msg.n; i++) {
      const bitmap = await capture.grabFrame();
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height); const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0); const px = ctx.getImageData(bitmap.width >> 1, bitmap.height >> 1, 1, 1).data;
      times.push(Math.round(performance.now() - t0)); sizes.push(`${bitmap.width}x${bitmap.height} rgb(${px[0]},${px[1]},${px[2]})`);
      await new Promise((r) => setTimeout(r, msg.intervalMs));
    }
    track.stop();
    reply({ ok: true, times, sizes });
  })().catch((e) => reply({ ok: false, message: String(e?.message ?? e) }));
  return true;
});
