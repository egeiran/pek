// The offscreen document for a filmstrip (plan §7.11): background hands it a tab stream id; it
// grabs a few frames of the element (ImageCapture: a <video> + drawImage gave black frames, S10a2),
// stitches them into one PNG and answers with it. It records nothing else and keeps nothing.
import { cropInFrame, FILMSTRIP, gridLayout } from "@/lib/filmstrip";
import type { Rect } from "@/lib/crop";

interface RecordRequest {
  type: "pek:record-filmstrip";
  streamId: string;
  rect: Rect;
  viewport: { width: number; height: number };
}

/** ImageCapture is in Chrome, not yet in TypeScript's DOM types. */
declare class ImageCapture {
  constructor(track: MediaStreamTrack);
  grabFrame(): Promise<ImageBitmap>;
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function record(request: RecordRequest): Promise<{ png: string; frames: number }> {
  const stream = await navigator.mediaDevices.getUserMedia({
    // Chrome's own constraint names for a tab stream; not in the standard types.
    video: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: request.streamId, maxFrameRate: 30 } } as unknown as MediaTrackConstraints,
    audio: false,
  });
  const [track] = stream.getVideoTracks();
  if (!track) throw new Error("no video track");
  try {
    const capture = new ImageCapture(track);
    const frames: ImageBitmap[] = [];
    for (let i = 0; i < FILMSTRIP.frames; i++) {
      frames.push(await capture.grabFrame());
      if (i < FILMSTRIP.frames - 1) await new Promise((resolve) => setTimeout(resolve, FILMSTRIP.intervalMs));
    }
    const first = frames[0];
    if (!first) throw new Error("no frames");
    const crop = cropInFrame(request.rect, request.viewport, { width: first.width, height: first.height });
    if (!crop) throw new Error("the element is outside the page");
    const grid = gridLayout(frames.length, crop);
    const canvas = new OffscreenCanvas(grid.width, grid.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    context.fillStyle = "#000";
    context.fillRect(0, 0, grid.width, grid.height);
    frames.forEach((frame, index) => {
      const at = grid.at(index);
      context.drawImage(frame, crop.x, crop.y, crop.width, crop.height, at.x, at.y, grid.cell.width, grid.cell.height);
      frame.close();
    });
    const blob = await canvas.convertToBlob({ type: "image/png" });
    return { png: toBase64(await blob.arrayBuffer()), frames: frames.length };
  } finally {
    for (const t of stream.getTracks()) t.stop();
  }
}

browser.runtime.onMessage.addListener((message: unknown, _sender, sendResponse: (answer: unknown) => void) => {
  const request = message as Partial<RecordRequest> | null;
  if (request?.type !== "pek:record-filmstrip") return;
  record(request as RecordRequest).then(
    (result) => sendResponse({ ok: true, ...result }),
    (error: unknown) => sendResponse({ ok: false, message: error instanceof Error ? error.message : String(error) }),
  );
  return true; // async answer
});
