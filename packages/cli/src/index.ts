#!/usr/bin/env node

import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import sirv from "sirv";
import { galleryApi, localGallery } from "./gallery";
import { webdavGallery } from "./webdav";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: "string" },
    "allow-origin": { type: "string", multiple: true },
    webdav: { type: "string" },
    root: { type: "string" },
    parent: { type: "string", multiple: true },
    origin: { type: "string" },
    "no-open": { type: "boolean" },
    help: { type: "boolean", short: "h" },
  },
});
if (values.help) {
  console.log(
    "mason-gallery [port] [--root DIRECTORY | --webdav URL] [--port PORT] [--no-open] [--parent ORIGIN] [--allow-origin ORIGIN] [--origin PUBLIC_ORIGIN]",
  );
  process.exit(0);
}
const port = Number(values.port ?? positionals[0] ?? 0);
if (
  positionals.length > 1 ||
  !Number.isInteger(port) ||
  port < 0 ||
  port > 65535
)
  throw Error("Invalid port");
function origin(value: string) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.origin !== value)
    throw Error("Expected an exact HTTP(S) origin");
  return url.origin;
}
const readers = (values["allow-origin"] ?? []).map((o) =>
  o === "tauri://localhost" ? o : origin(o),
);
const parents = (values.parent ?? []).map(origin);
const external = values.origin ? origin(values.origin) : null;
if (values.webdav && values.root) throw Error("Select one source");
const api = values.webdav
  ? galleryApi(webdavGallery(values.webdav))
  : values.root
    ? galleryApi(await localGallery(values.root))
    : null;
const webDir = fileURLToPath(new URL("./web/", import.meta.url));
const serve = sirv(webDir, { etag: true });
const server = createServer((req, res) => {
  const allowed = [`127.0.0.1:${localPort}`, `localhost:${localPort}`];
  if (external) allowed.push(new URL(external).host);
  if (!allowed.includes(req.headers.host ?? "")) {
    res.writeHead(403).end();
    return;
  }
  const url = URL.parse(req.url ?? "/", "http://127.0.0.1");
  if (!url || url.origin !== "http://127.0.0.1") {
    res.writeHead(400).end();
    return;
  }
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    `frame-ancestors 'self' ${parents.join(" ")}`,
  );
  if (url.pathname.startsWith("/api/")) {
    if (!api) {
      res.writeHead(404).end();
      return;
    }
    if (readers.length) {
      res.setHeader("Vary", "Origin");
      const from = req.headers.origin;
      if (from && readers.includes(from))
        res.setHeader("Access-Control-Allow-Origin", from);
    } else res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    void api(req, res, url);
    return;
  }
  if (!["GET", "HEAD"].includes(req.method ?? "")) {
    res.writeHead(405).end();
    return;
  }
  if (
    url.pathname === "/mason-gallery.js" ||
    url.pathname === "/mason-react.js"
  )
    res.setHeader("Access-Control-Allow-Origin", "*");
  if (url.pathname === "/" && api) {
    res.writeHead(302, { Location: "/embed/?manifest=/api/v1/gallery" }).end();
    return;
  }
  serve(req, res, () => {
    if (url.pathname.startsWith("/app/")) {
      req.url = "/app/index.html";
      serve(req, res);
      return;
    }
    res.writeHead(404).end();
  });
});
let localPort = port;
server.listen(port, "127.0.0.1", () => {
  const addr = server.address();
  if (addr && typeof addr === "object") localPort = addr.port;
  const url = `http://127.0.0.1:${localPort}/`;
  console.log(`MasonGallery running at ${url}`);
  if (values["no-open"]) return;
  const open =
    process.platform === "win32"
      ? "explorer.exe"
      : process.platform === "darwin"
        ? "open"
        : "xdg-open";
  execFile(open, [url], (err) => {
    if (err && process.platform !== "win32") console.warn(`Open ${url}`);
  });
});
