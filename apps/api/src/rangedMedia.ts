import type { VideoSource } from "./storage.js";

/** Sirve un medio privado por partes para que el reproductor pueda adelantar. */
export async function serveRangedMedia(range: string | undefined, v: VideoSource, contentType: string) {
  const headers: Record<string, string> = { "Content-Type": contentType, "Accept-Ranges": "bytes", "Cache-Control": "no-store" };
  let start = 0;
  let end = v.size - 1;
  let status = 200;
  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (m && (m[1] || m[2])) {
    if (m[1]) {
      start = Number(m[1]);
      if (m[2]) end = Math.min(Number(m[2]), v.size - 1);
    } else if (m[2]) {
      start = Math.max(0, v.size - Number(m[2]));
    }
    if (start > end || start >= v.size) {
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${v.size}` } });
    }
    status = 206;
    headers["Content-Range"] = `bytes ${start}-${end}/${v.size}`;
  }
  headers["Content-Length"] = String(end - start + 1);
  const body = await v.open(start, end);
  return new Response(body, { status, headers });
}
