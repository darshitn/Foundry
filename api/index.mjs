import { requestHandler } from "../server.mjs";
import { postgresStore } from "../lib/postgres.mjs";
import { imageReader } from "../lib/vision.mjs";

export default requestHandler({
  store: postgresStore(process.env.DATABASE_URL),
  secure: true,
  staffKeys: process.env.STAFF_ACCESS_KEYS,
  analyze: imageReader({ apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL }),
});
