import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import sharp from "sharp";

const formats: Record<string, string> = {
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".jfif": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
};
export function imageType(filename: string) {
  return formats[path.extname(filename).toLowerCase()];
}
export interface Entry {
  name: string;
  revision: string;
  open(signal: AbortSignal): Promise<Readable>;
}
export type Source = () => Promise<Entry[]>;

export async function localGallery(directory: string): Promise<Source> {
  const root = await realpath(directory);
  if (!(await stat(root)).isDirectory())
    throw Error("Expected a gallery directory");
  return async () => {
    const entries: Entry[] = [];
    const pending = [root];
    while (pending.length) {
      const dir = pending.pop();
      if (!dir || (await realpath(dir)) !== dir) continue;
      for (const item of await readdir(dir, { withFileTypes: true })) {
        if (item.name.startsWith(".") || item.isSymbolicLink()) continue;
        const file = path.join(dir, item.name);
        if (item.isDirectory()) pending.push(file);
        if (!item.isFile() || !imageType(file)) continue;
        const info = await stat(file);
        entries.push({
          name: path.relative(root, file).split(path.sep).join("/"),
          revision: [info.size, info.mtimeMs].join("-"),
          async open(signal) {
            if ((await realpath(file)) !== file) throw Error("Source changed");
            return createReadStream(file, { signal });
          },
        });
      }
    }
    return entries;
  };
}
const hash = (key: string) =>
  createHash("sha256").update(key).digest("hex").slice(0, 32);
const compare = new Intl.Collator("en", { numeric: true });
async function catalog(source: Source) {
  const entries = await source();
  entries.sort((a, b) => compare.compare(a.name, b.name));
  const files = new Map(entries.map((entry) => [hash(entry.name), entry]));
  const items = Array.from(files, ([id, entry]) => {
    const base = `/api/v1/images/${id}`;
    const version = `?v=${hash(entry.revision)}`;
    return {
      id,
      path: entry.name,
      src: base + version,
      thumb: `${base}/thumb${version}`,
    };
  });
  return { files, items };
}

function thumbnails() {
  const cache = new Map<string, Buffer>();
  const pending = new Map<string, Promise<Buffer>>();
  let size = 0;
  let active = 0;
  const queue: Array<() => void> = [];
  return async (key: string, entry: Entry) => {
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      return hit;
    }
    const generating = pending.get(key);
    if (generating) return generating;
    if (pending.size >= 128) return null;
    const generate = async () => {
      if (active >= 4) await new Promise<void>((resume) => queue.push(resume));
      else active++;
      const signal = AbortSignal.timeout(30000);
      const stream = await entry.open(signal);
      const image = sharp({ limitInputPixels: 80_000_000 })
        .rotate()
        .resize({
          width: 640,
          height: 960,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 78 });
      const [data] = await Promise.all([
        image.toBuffer(),
        pipeline(stream, image, { signal }),
      ]);
      cache.set(key, data);
      size += data.length;
      for (const [id, buf] of cache) {
        if (size <= 32 * 1024 * 1024) break;
        cache.delete(id);
        size -= buf.length;
      }
      return data;
    };
    const result = generate().finally(() => {
      pending.delete(key);
      const resume = queue.shift();
      if (resume) resume();
      else active--;
    });
    pending.set(key, result);
    return result;
  };
}

export function galleryApi(source: Source) {
  const thumb = thumbnails();
  let current: ReturnType<typeof catalog> | undefined;
  let expires = 0;
  return async (req: IncomingMessage, res: ServerResponse, url: URL) => {
    const fail = (status: number) => {
      res.writeHead(status);
      res.end();
    };
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    if (req.method !== "GET" && req.method !== "HEAD") return fail(405);
    const match = /^\/api\/v1\/images\/([0-9a-f]{32})(\/thumb)?$/.exec(
      url.pathname,
    );
    const list = url.pathname === "/api/v1/gallery";
    if (!match && !list) return fail(404);
    try {
      if (
        !current ||
        (list && !url.searchParams.has("offset") && Date.now() > expires)
      ) {
        expires = Date.now() + 60000;
        current = catalog(source).catch((err) => {
          current = undefined;
          throw err;
        });
      }
      const { files, items } = await current;
      if (list) {
        const offset = Number(url.searchParams.get("offset") ?? 0);
        const limit = Number(url.searchParams.get("limit") ?? 100);
        if (
          !Number.isSafeInteger(offset) ||
          offset < 0 ||
          !Number.isInteger(limit) ||
          limit < 1 ||
          limit > 500
        )
          return fail(400);
        const next =
          offset + limit < items.length
            ? `/api/v1/gallery?offset=${offset + limit}&limit=${limit}`
            : null;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(
          JSON.stringify({
            version: 1,
            items: items.slice(offset, offset + limit),
            next,
            total: items.length,
          }),
        );
        return;
      }
      const id = match?.[1] ?? "";
      const entry = files.get(id);
      if (!entry) return fail(404);
      if (match?.[2]) {
        const data = await thumb(id + hash(entry.revision), entry);
        if (!data) {
          res.setHeader("Retry-After", "1");
          return fail(503);
        }
        res.setHeader("Content-Type", "image/webp");
        res.end(data);
        return;
      }
      res.setHeader(
        "Content-Type",
        imageType(entry.name) ?? "application/octet-stream",
      );
      res.setHeader(
        "Content-Disposition",
        "inline; filename*=UTF-8''" +
          encodeURIComponent(path.basename(entry.name)).replace(/'/g, "%27"),
      );
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      const controller = new AbortController();
      res.once("close", () => controller.abort());
      const stream = await entry.open(controller.signal);
      await pipeline(stream, res, { signal: controller.signal });
    } catch {
      if (!res.headersSent && !res.destroyed) fail(502);
      else res.destroy();
    }
  };
}
