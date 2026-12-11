import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";

const assets = fileURLToPath(new URL("../public/", import.meta.url));
const files = new Set([
  "/",
  "/app.js",
  "/views.js",
  "/case-library.js",
  "/practice-index.js",
  "/guided-demo.js",
  ...["calculator","bottle","keys","earbuds","textbook"].flatMap(id =>
    [300,640].map(width => "/cases/" + id + "-" + width + ".jpg")),
  "/cases/dent-640.jpg",
  "/cases/backpacks-300.jpg",
  "/fonts/barlow-condensed-700-latin.woff2",
  "/fonts/barlow-condensed-700-latin-ext.woff2",
  "/photo.js",
  "/styles.css",
  "/backpacks.jpg",
  "/favicon.svg",
]);
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
};

export function isPublicAsset(method, pathname) {
  return files.has(pathname) && (method === "GET" || method === "HEAD");
}

export async function sendPublicAsset(req, res, pathname, cache) {
  const file = pathname === "/" ? "index.html" : pathname.slice(1);
  if (!cache.has(file)) {
    const bytes = await readFile(resolve(assets, file));
    const etag =
      '"' + createHash("sha256").update(bytes).digest("base64url") + '"';
    cache.set(file, { bytes, etag });
  }
  const { bytes, etag } = cache.get(file);
  res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
  res.setHeader("ETag", etag);
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304);
    res.end();
    return;
  }
  res.writeHead(200, {
    "Content-Type": types[extname(file)],
    "Content-Length": bytes.length,
  });
  res.end(req.method === "HEAD" ? undefined : bytes);
}
