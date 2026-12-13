import { staffPractice } from "./lib/staff-practice.mjs";
import { scheduleRetention } from "./lib/retention.mjs";
import { sessionAccess } from "./lib/session-access.mjs";
import http from "node:http";
import { createHash } from "node:crypto";
import { staticFileHandler } from "./lib/static-files.mjs";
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
import { photoReviews } from "./lib/photo-reviews.mjs";
import { readJsonObject } from "./lib/request-body.mjs";
import { practiceLibrary } from "./lib/practice-library.mjs";
import { pairedPractice } from "./lib/paired-practice.mjs";
import { staffAccess } from "./lib/staff-access.mjs";

const writeWindowMs = 60_000;
const maxWritesPerWindow = 45;

function sendError(req, res, json, error) {
  if (error instanceof Problem && error.status === 429) res.setHeader("Retry-After", String(writeWindowMs / 1000));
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

function throttle() {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    // Fixed windows are inserted in expiration order.
    for (const [k, v] of hits) {
      if (v.until > now) break;
      hits.delete(k);
    }
    const bucket = hits.get(key);
    if (!bucket) {
      if (hits.size >= 10000) throw new Problem(429, "Desk busy. Please retry in a minute.");
      hits.set(key, { count: 1, until: now + writeWindowMs });
      return;
    }
    if (++bucket.count > maxWritesPerWindow)
      throw new Problem(429, "Too many actions. Please wait a minute.");
  };
}
export function application(options) {
  return http.createServer(requestHandler(options));
}
export function requestHandler({
  store = localStore(resolve(".data/cases.json")),
  analyze = imageReader(),
  secure = false,
  staffKeys,
} = {}) {
  const desk = service(store),
    limit = throttle();
  const serveStatic = staticFileHandler();
  const practice = practiceLibrary(store);
  const paired = pairedPractice(store, practice);
  const staff = staffAccess(staffKeys);
  const practiceReview = staffPractice(store);
  async function limitWrites(user, address) {
    await store.run(async tx => {
      const now = Date.now();
      const network = createHash("sha256").update(address).digest("hex");
      for (const [collection,id] of [["networkLimits",network], ["writeLimits",user]]) {
        const last = await tx.get(collection,id);
        const bucket = last?.until > now ? last : { id, count: 0, until: now + writeWindowMs };
        if (bucket.count >= maxWritesPerWindow)
          throw new Problem(429, "Too many actions. Please wait a minute.");
        tx.put(collection, { ...bucket, count: bucket.count + 1 });
      }
    });
  }
  const access = sessionAccess(store);
  const photos = photoReviews(store, analyze);

  async function sendDashboard(req, res, url, user) {
    const demo = url.searchParams.get("demo") === "1";
    const previous = req.headers["if-none-match"];
    const page = req.headers["x-foundry-page"] ?? "reports:0";
    if (!/^(reports|matches):[0-9]{1,8}$/.test(page)) throw new Problem(400, "Invalid history page.");
    const [kind, number] = page.split(":");
    const result = await desk.dashboard(user, demo, {
      previous, paging: demo ? null : { kind, number:Number(number), size:40 },
      tagFor: (revision) => '"' + createHash("sha256").update("foundry-desk-v6")
        .update(JSON.stringify([user, demo, page, revision])).digest("base64url") + '"',
    });
    if (!result.dashboard) {
      res.writeHead(304, { ETag: result.tag });
      return res.end();
    }
    const payload = JSON.stringify({ ...result.dashboard, categories, places, questions });
    const tag = result.tag ?? '"' + createHash("sha256").update(user).update(payload).digest("base64url") + '"';
    res.setHeader("ETag", tag);
    if (req.headers["if-none-match"] === tag) {
      res.writeHead(304);
      return res.end();
    }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.end(payload);
  }

  async function handleStaff(p, user, data, authorization, json) {
    if (p === "/api/staff/practice") return json(await practiceReview(user,data));
    if (p === "/api/staff/history") {
      staff(authorization);
      return json(await desk.reviewHistory());
    }
    if (p === "/api/staff/reviews") {
      staff(authorization);
      return json(await desk.reviewQueue());
    }
    const review = /^\/api\/staff\/reviews\/([a-f0-9]{32})$/.exec(p);
    if (review) return json(await desk.resolveReview(review[1], data.decision, staff(authorization)));
    throw new Problem(404, "Unknown endpoint.");
  }

  async function readWrite(req, user, p) {
    const origin = req.headers.origin;
    const expectedOrigin = (secure ? "https://" : "http://") + req.headers.host;
    if (req.headers["sec-fetch-site"] === "cross-site" ||
        (origin !== undefined && origin !== expectedOrigin))
      throw new Problem(403, "Cross-site request refused.");
    const address = req.socket.remoteAddress || "unknown";
    limit("ip:" + address);
    await limitWrites(user, address);
    const acceptsPhoto = p === "/api/photos/analyze" || p === "/api/reports";
    return readJsonObject(req, acceptsPhoto ? 2100000 : 4096);
  }

  async function handleWrite({p, user, session, req, json, setCookie, room, trial, data}) {
    if (p === "/api/access/key") return json(await access.issue(session.id));
    if (p === "/api/access/restore") {
      setCookie(await access.restore(session.id, data.key));
      return json({restored:true});
    }
    if (p.startsWith("/api/staff/"))
      return handleStaff(p, user, data, req.headers.authorization, json);
    if (p === "/api/rooms") return json(await paired(user, null, "create"), 201);
    if (room?.[2]) return json(await paired(user, room[1], room[2], data));
    if (trial?.[2]) return json(await practice(user, trial[1], trial[2], data));
    if (p === "/api/demo") {
      await desk.demo(user);
      return json({ message: "Practice case opened." });
    }
    if (p === "/api/demo/replay") {
      await desk.replay(user, data.sharedClue === true);
      return json({ message: "Practice case restarted." });
    }
    if (p === "/api/photos/analyze") {
      return json(await photos.preview(user, data));
    }
    if (p === "/api/reports") {
      const result = await desk.report(
        user,
        data,
        () => photos.forReport(user, data),
      );
      return json(result, 201);
    }
    const route =
      /^\/api\/matches\/([a-f0-9]{32})\/(verify|redeem|renew|schedule)$/.exec(p);
    if (route?.[2] === "schedule") return json(await desk.schedule(user, route[1], data));
    if (route?.[2] === "renew") return json(await desk.renew(user, route[1]));
    if (route)
      return json(
        route[2] === "verify"
          ? await desk.verify(user, route[1], data.answer)
          : await desk.redeem(user, route[1], data.code),
      );
    throw new Problem(404, "Unknown endpoint.");
  }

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
      const url = new URL(req.url, "http://localhost"),
        p = url.pathname;
      if (p === "/healthz" && req.method === "GET")
        return json({ status: "ok" });
      if (await serveStatic(req, res, p)) return;
      if (!p.startsWith("/api/")) throw new Problem(404, "Page not found.");
      const token = req.headers.cookie?.match(/(?:^|;\s*)foundry=((?:v2\.)?[a-f0-9]{64})(?:;|$)/)?.[1];
      if (!token && req.method !== "GET") throw new Problem(401, "Open the desk before submitting.");
      function setCookie(value) {
        res.setHeader("Set-Cookie","foundry=" + value +
          "; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000" + (secure ? "; Secure" : ""));
      }
      const session = await access.open(token,req.method === "GET");
      if (session.cookie) setCookie(session.cookie);
      const user = session.user;
      if (req.method === "GET" && p === "/api/activity") return json(await desk.campusActivity());
      if (req.method === "GET" && p === "/api/desk")
        return await sendDashboard(req, res, url, user);
      const trial = /^\/api\/practice\/([a-z]+)(?:\/(open|reset|advance|verify|renew|redeem))?$/.exec(p);
      const room = /^\/api\/rooms\/([a-f0-9]{32})(?:\/(join|verify|renew|redeem))?$/.exec(p);
      if (room && !room[2] && req.method === "GET") return json(await paired(user, room[1], "read"));
      if (trial && !trial[2] && req.method === "GET") return json(await practice(user, trial[1], "read"));
      if (req.method !== "POST") throw new Problem(404, "Unknown endpoint.");
      const data = await readWrite(req, user, p);
      return await handleWrite({p, user, session, req, json, setCookie, room, trial, data});
    } catch (error) {
      sendError(req, res, json, error);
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
  const store = project ? firestoreStore(project)
    : localStore(resolve(process.env.DATA_FILE ?? ".data/cases.json"));
  const policy = process.env.FOUNDRY_RETENTION;
  if (policy === "enabled" || policy === "preview") scheduleRetention(store,{
    apply:policy === "enabled",
    auditDays:process.env.FOUNDRY_AUDIT_DAYS == null ? undefined : Number(process.env.FOUNDRY_AUDIT_DAYS)
  });
  const app = application({
    store,
    analyze: imageReader({
      apiKey: process.env.GEMINI_API_KEY,
      project: process.env.VERTEX_PROJECT,
      model: process.env.GEMINI_MODEL,
    }),
    secure: Boolean(process.env.K_SERVICE),
    staffKeys: process.env.STAFF_ACCESS_KEYS,
  });
  app.listen(
    Number(process.env.PORT ?? 8080),
    process.env.K_SERVICE ? "0.0.0.0" : "127.0.0.1",
    () =>
      console.log("Foundry listening on port " + (process.env.PORT ?? 8080)),
  );
}
