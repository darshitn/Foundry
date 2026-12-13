import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";

const assets = fileURLToPath(new URL("../public/", import.meta.url));
const files = new Set([
  "/",
  "/app.js",
  "/api.js",
  "/activity.js",
  "/views.js",
  "/staff.js",
  "/case-library.js",
  "/guided-demo.js",
  ...["calculator","bottle","keys","earbuds","textbook","wallet","glasses","umbrella"].flatMap(id =>
    [300,640].map(width => `/cases/${id}-${width}.jpg`)),
  "/cases/library-wide.jpg", "/cases/handover.jpg", "/cases/library-bags.jpg", "/cases/bag-a.jpg", "/cases/bag-b.jpg",
  "/cases/dent-640.jpg",
  "/cases/backpacks-300.jpg",
  "/photo.js",
  "/styles.css",
  "/backpacks.jpg",
  "/favicon.svg",
  "/fonts/barlow-condensed-700-latin.woff2",
  "/fonts/barlow-condensed-700-latin-ext.woff2",
]);
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
};

export function staticFileHandler() {
  const staticFiles = new Map();
  return async function serve(req, res, p) {
    if (!files.has(p) || !["GET", "HEAD"].includes(req.method)) return false;
    const file = p === "/" ? "index.html" : p.slice(1);
    if (!staticFiles.has(file)) {
      const bytes = await readFile(resolve(assets, file));
      const etag =
        '"' + createHash("sha256").update(bytes).digest("base64url") + '"';
      staticFiles.set(file, { bytes, etag });
    }
    const { bytes, etag } = staticFiles.get(file);
    res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
    res.setHeader("ETag", etag);
    if (req.headers["if-none-match"] === etag) {
      res.writeHead(304);
      res.end();
      return true;
    }
    res.writeHead(200, {
      "Content-Type": types[extname(file)],
      "Content-Length": bytes.length,
    });
    res.end(req.method === "HEAD" ? undefined : bytes);
    return true;
  };
}
