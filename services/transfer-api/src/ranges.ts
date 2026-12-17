import { Readable } from "node:stream";

export function byteRange(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  const first = Number(match[1]),
    last = Number(match[2]);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return null;
  const start = match[1] ? first : Math.max(0, size - last);
  const end = match[1] && match[2] ? Math.min(last, size - 1) : size - 1;
  if (start >= size || end < start || (!match[1] && last === 0)) return null;
  return { start, end };
}

/** Gokapi encrypted streams cannot seek. Discard the prefix on the NAS with
 * bounded memory and stop decrypting as soon as the requested range is sent. */
export function rangeResponse(
  response: Response,
  range: { start: number; end: number },
  size: number,
) {
  if (response.status !== 200 || !response.body) return response;
  const upstream = Readable.fromWeb(response.body as any);
  async function* selectedBytes() {
    let offset = 0;
    try {
      for await (const chunk of upstream) {
        const bytes = chunk as Buffer;
        const next = offset + bytes.length;
        if (next > range.start) {
          yield bytes.subarray(
            Math.max(0, range.start - offset),
            Math.min(bytes.length, range.end + 1 - offset),
          );
        }
        offset = next;
        if (offset > range.end) return;
      }
      throw new Error("Source ended before the requested byte range");
    } finally {
      upstream.destroy();
    }
  }
  const headers = new Headers(response.headers);
  headers.set("Content-Length", String(range.end - range.start + 1));
  headers.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
  headers.set("Accept-Ranges", "bytes");
  return new Response(Readable.toWeb(Readable.from(selectedBytes())) as any, {
    status: 206,
    headers,
  });
}
