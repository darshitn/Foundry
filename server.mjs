import http from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { localStore, firestoreStore } from "./lib/store.mjs";
import {
  service,
  Problem,
  categories,
  places,
  questions,
} from "./lib/recovery.mjs";
import { imageReader } from "./lib/vision.mjs";
import { isPublicAsset, sendPublicAsset } from "./lib/public-assets.mjs";
import { photoReviews } from "./lib/photo-reviews.mjs";
import { readJsonObject } from "./lib/request-body.mjs";
import { practiceLibrary } from "./lib/practice-library.mjs";

function createRateLimiter() {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    // Fixed windows are inserted in expiration order.
    for (const [keyToExpire, window] of hits) {
      if (window.until > now) break;
      hits.delete(keyToExpire);
    }
    const bucket = hits.get(key);
    if (!bucket) {
      if (hits.size >= 10000) throw new Problem(429, "Desk busy. Please retry in a minute.");
      hits.set(key, { count: 1, until: now + 60000 });
      return;
    }
    if (++bucket.count > 45)
      throw new Problem(429, "Too many actions. Please wait a minute.");
  };
}
function sessionUser(req, res, secure) {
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
  return createHash("sha256").update(token).digest("hex");
}

async function sendDashboard(desk, user, demo, req, res) {
  const previous = req.headers["if-none-match"];
  const result = await desk.dashboard(user, demo, {
    previous,
    tagFor: (revision) => '"' + createHash("sha256").update("foundry-desk-v4")
      .update(JSON.stringify([user, demo, revision])).digest("base64url") + '"',
  });
  if (!result.dashboard) {
    res.writeHead(304, { ETag: result.tag });
    return res.end();
  }
  const payload = JSON.stringify({ ...result.dashboard, categories, places, questions });
  const tag = result.tag ?? '"' + createHash("sha256").update(user).update(payload).digest("base64url") + '"';
  res.setHeader("ETag", tag);
  if (previous === tag) {
    res.writeHead(304);
    return res.end();
  }
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.end(payload);
}

export function application(options) {
  return http.createServer(requestHandler(options));
}
export function requestHandler({
  store = localStore(resolve(".data/cases.json")),
  analyze = imageReader(),
  secure = false,
} = {}) {
  const desk = service(store);
  const practice = practiceLibrary(store);
  const limit = createRateLimiter();
  const staticFiles = new Map();
  const photos = photoReviews(store, analyze);
  return async (req, res) => {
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
      const url = new URL(req.url, "http://localhost");
      const { pathname } = url;
      if (pathname === "/healthz" && req.method === "GET")
        return json({ status: "ok" });
      if (isPublicAsset(req.method, pathname)) {
        await sendPublicAsset(req, res, pathname, staticFiles);
        return;
      }
      if (!pathname.startsWith("/api/")) throw new Problem(404, "Page not found.");
      if (req.method === "GET" && pathname === "/api/found-board") return json(await desk.foundBoard());
      const user = sessionUser(req, res, secure);
      if (req.method === "GET" && pathname === "/api/desk") {
        await sendDashboard(desk, user, url.searchParams.get("demo") === "1", req, res);
        return;
      }
      const trial = /^\/api\/practice\/([a-z]+)(?:\/(open|reset|advance|wait|filefound|filelost|verify|renew|redeem))?$/.exec(pathname);
      if (trial && !trial[2] && req.method === "GET") return json(await practice(user, trial[1], "read"));
      if (req.method !== "POST") throw new Problem(404, "Unknown endpoint.");
      const origin = req.headers.origin;
      const expectedOrigin = (secure ? "https://" : "http://") + req.headers.host;
      if (req.headers["sec-fetch-site"] === "cross-site" ||
          (origin !== undefined && origin !== expectedOrigin))
        throw new Problem(403, "Cross-site request refused.");
      limit("ip:" + req.socket.remoteAddress);
      limit(user);
      const acceptsPhoto = pathname === "/api/photos/analyze" || pathname === "/api/reports";
      const data = await readJsonObject(req, acceptsPhoto ? 2100000 : 4096);
      if (trial?.[2]) return json(await practice(user, trial[1], trial[2], data));
      if (pathname === "/api/demo") {
        await desk.demo(user);
        return json({ message: "Practice case opened." });
      }
      if (pathname === "/api/demo/replay") {
        await desk.replay(user, data.sharedClue === true);
        return json({ message: "Practice case restarted." });
      }
      if (pathname === "/api/photos/analyze") return json(await photos.preview(user, data));
      if (pathname === "/api/reports") {
        const report = await desk.report(user, data, () => photos.forReport(user, data));
        return json(report, 201);
      }
      const route =
        /^\/api\/matches\/([a-f0-9]{32})\/(verify|redeem|renew)$/.exec(pathname);
      if (!route) throw new Problem(404, "Unknown endpoint.");
      const [, matchId, action] = route;
      if (action === "renew") return json(await desk.renew(user, matchId));
      if (action === "verify") return json(await desk.verify(user, matchId, data.answer));
      return json(await desk.redeem(user, matchId, data.code));
    } catch (error) {
      if (error instanceof Problem && error.status === 413 && req.httpVersionMajor === 1)
        res.setHeader("Connection", "close");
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
  };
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
