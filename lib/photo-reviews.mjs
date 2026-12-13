import { createHash, randomBytes } from "node:crypto";
import { Problem } from "./validation.mjs";

const hourlySessionLimit = 20;
const hourlyDeskLimit = 240;
const hour = 60 * 60 * 1000;
export const photoFingerprint = photo => typeof photo === "string"
  ? createHash("sha256").update(photo).digest("hex") : undefined;

export function photoReviews(store, analyze) {
  async function reviewPhoto(user, data) {
    if (!data.photo) return analyze(data.photo, data.palette);
    if (typeof data.photo !== "string" || data.photo.length > 2000000)
      throw new Problem(400, "Invalid photo.");
    // Reserve capacity transactionally before calling the external provider.
    const now = Date.now();
    const reserve = () => store.run(async (tx) => {
      for (const [id, maximum] of [[user, hourlySessionLimit], ["desk-total", hourlyDeskLimit]]) {
        const previous = await tx.get("photoLimits", id);
        const window = previous?.until > now ? previous : { id, count: 0, until: now + hour };
        if (window.count >= maximum) throw new Problem(429, "Photo limit reached. File with text or try later.");
        tx.put("photoLimits", { ...window, count: window.count + 1 });
      }
    });
    if (analyze.reservesProviderQuota) return analyze(data.photo, data.palette, reserve, user);
    await reserve();
    return analyze(data.photo, data.palette);
  }

  return {
    async preview(user, data) {
      const analysis = await reviewPhoto(user, data);
      if (!data.photo) return analysis;
      const receipt = randomBytes(24).toString("hex");
      await store.run(async (tx) => {
        const previous = await tx.get("photoReviews", user);
        const active = (previous?.entries ?? []).filter((entry) => entry.until > Date.now());
        active.push({ receipt, analysis, photoDigest: photoFingerprint(data.photo), until: Date.now() + hour });
        tx.put("photoReviews", { id: user, entries: active.slice(-hourlySessionLimit) });
      });
      return { ...analysis, receipt };
    },
    async forReport(user, data) {
      if (data.photoReceipt === undefined) return reviewPhoto(user, data);
      const saved = await store.run((tx) => tx.get("photoReviews", user));
      const entry = saved?.entries.find((item) => item.receipt === data.photoReceipt && item.until > Date.now());
      if (!entry) throw new Problem(400, "Photo review expired. Choose the photo again.");
      return { ...entry.analysis, photoDigest: entry.photoDigest };
    },
  };
}
