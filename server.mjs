import http from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { localStore, firestoreStore } from "./lib/store.mjs";
import {
  service,
  Problem,
  categories,
  places,
  questions,
} from "./lib/recovery.mjs";
import { imageReader } from "./lib/vision.mjs";

const assets = fileURLToPath(new URL("./public/", import.meta.url));
const files = new Set([
  "/",
  "/app.js",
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
  ".svg": "image/svg+xml",
};
async function body(req) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json")
    throw new Problem(415, "Send JSON.");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2100000)
      throw new Problem(413, "Report exceeds the upload limit.");
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks));
    if (!data || Array.isArray(data) || typeof data !== "object") throw Error();
    return data;
  } catch {
    throw new Problem(400, "Invalid JSON report.");
  }
}
function throttle() {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    if (hits.size > 5000)
      for (const [k, v] of hits) if (v.until <= now) hits.delete(k);
    const bucket = hits.get(key);
    if (!bucket || bucket.until <= now) {
      hits.set(key, { count: 1, until: now + 60000 });
      return;
    }
    if (++bucket.count > 45)
      throw new Problem(429, "Too many actions. Please wait a minute.");
  };
}
export function application({
  store = localStore(resolve(".data/cases.json")),
  analyze = imageReader(),
  secure = false,
} = {}) {
  const desk = service(store),
    limit = throttle();
  const staticFiles = new Map();
  return http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    res.setHeader("Cache-Control", "no-store");
    function json(data, status = 200) {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });
      res.end(JSON.stringify(data));
    }
    try {
      const url = new URL(req.url, "http://localhost"),
        p = url.pathname;
      if (p === "/healthz" && req.method === "GET")
        return json({ status: "ok" });
      if (files.has(p) && ["GET", "HEAD"].includes(req.method)) {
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
          return;
        }
        res.writeHead(200, {
          "Content-Type": types[extname(file)],
          "Content-Length": bytes.length,
        });
        res.end(req.method === "HEAD" ? undefined : bytes);
        return;
      }
      if (!p.startsWith("/api/")) throw new Problem(404, "Page not found.");
      const session = req.headers.cookie?.match(
        /(?:^|;\s*)foundry=([a-f0-9]{64})(?:;|$)/,
      )?.[1];
      if (!session && req.method !== "GET")
        throw new Problem(401, "Open the desk before submitting.");
      const token = session ?? randomBytes(32).toString("hex");
      if (!session)
        res.setHeader(
          "Set-Cookie",
          "foundry=" +
            token +
            "; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000" +
            (secure ? "; Secure" : ""),
        );
      const user = createHash("sha256").update(token).digest("hex");
      if (req.method === "GET" && p === "/api/desk")
        return json({
          ...(await desk.dashboard(user, url.searchParams.get("demo") === "1")),
          categories,
          places,
          questions,
        });
      if (req.method !== "POST") throw new Problem(404, "Unknown endpoint.");
      if (
        req.headers.origin &&
        new URL(req.headers.origin).host !== req.headers.host
      )
        throw new Problem(403, "Cross-site request refused.");
      limit(user);
      limit("ip:" + req.socket.remoteAddress);
      const data = await body(req);
      if (p === "/api/demo") {
        await desk.demo(user);
        return json({ message: "Practice case opened." });
      }
      if (p === "/api/demo/replay") {
        await desk.replay(user, data.sharedClue === true);
        return json({ message: "Practice case restarted." });
      }
      if (p === "/api/photos/analyze")
        return json(await analyze(data.photo, data.palette));
      if (p === "/api/reports") {
        const result = await desk.report(
          user,
          data,
          await analyze(data.photo, data.palette),
        );
        return json(result, 201);
      }
      const route =
        /^\/api\/matches\/([a-f0-9]{32})\/(verify|redeem|renew)$/.exec(p);
      if (route?.[2] === "renew") return json(await desk.renew(user, route[1]));
      if (route)
        return json(
          route[2] === "verify"
            ? await desk.verify(user, route[1], data.answer)
            : await desk.redeem(user, route[1], data.code),
        );
      throw new Problem(404, "Unknown endpoint.");
    } catch (error) {
      if (!(error instanceof Problem))
        console.error(
          "Request failed:",
          error.cloudCode ?? error.code ?? error.name,
        );
      json(
        {
          error:
            error instanceof Problem
              ? error.message
              : "The recovery desk is unavailable. Please retry.",
        },
        error instanceof Problem ? error.status : 503,
      );
    }
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const project = process.env.FIRESTORE_PROJECT;
  if (process.env.K_SERVICE && !project)
    throw new Error("Set FIRESTORE_PROJECT for durable Cloud Run storage.");
  const app = application({
    store: project
      ? firestoreStore(project)
      : localStore(resolve(process.env.DATA_FILE ?? ".data/cases.json")),
    analyze: imageReader({
      apiKey: process.env.GEMINI_API_KEY,
      project: process.env.VERTEX_PROJECT,
      model: process.env.GEMINI_MODEL,
    }),
    secure: Boolean(process.env.K_SERVICE),
  });
  app.listen(
    Number(process.env.PORT ?? 8080),
    process.env.K_SERVICE ? "0.0.0.0" : "127.0.0.1",
    () =>
      console.log("Foundry listening on port " + (process.env.PORT ?? 8080)),
  );
}
