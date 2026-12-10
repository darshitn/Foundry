import { randomBytes } from "node:crypto";
import { Problem } from "./validation.mjs";

const hourMs = 60 * 60 * 1000;
const sessionLimit = 20;
const deskLimit = 240;
const maxPhotoLength = 2_000_000;

export function photoReviews(store, analyze) {
  async function analyzePhoto(user, { photo, palette }) {
    if (!photo) return analyze(photo, palette);
    if (typeof photo !== "string" || photo.length > maxPhotoLength)
      throw new Problem(400, "Invalid photo.");

    // Reserve both budgets atomically before starting a provider call.
    const now = Date.now();
    await store.run(async (tx) => {
      for (const [id, limit] of [[user, sessionLimit], ["desk-total", deskLimit]]) {
        const previous = await tx.get("photoLimits", id);
        const window = previous?.until > now ? previous : { id, count: 0, until: now + hourMs };
        if (window.count >= limit)
          throw new Problem(429, "Photo limit reached. File with text or try later.");
        tx.put("photoLimits", { ...window, count: window.count + 1 });
      }
    });
    return analyze(photo, palette);
  }

  return {
    async preview(user, data) {
      const analysis = await analyzePhoto(user, data);
      if (!data.photo) return analysis;

      const receipt = randomBytes(24).toString("hex");
      await store.run(async (tx) => {
        const saved = await tx.get("photoReviews", user);
        const entries = (saved?.entries ?? []).filter(entry => entry.until > Date.now());
        entries.push({ receipt, analysis, until: Date.now() + hourMs });
        tx.put("photoReviews", { id: user, entries: entries.slice(-sessionLimit) });
      });
      return { ...analysis, receipt };
    },

    async forReport(user, data) {
      if (data.photoReceipt === undefined) return analyzePhoto(user, data);
      const saved = await store.run(tx => tx.get("photoReviews", user));
      const entry = saved?.entries.find(review =>
        review.receipt === data.photoReceipt && review.until > Date.now()
      );
      if (!entry) throw new Problem(400, "Photo review expired. Choose the photo again.");
      return entry.analysis;
    },
  };
}
