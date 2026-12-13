import { Problem } from "./validation.mjs";

const utf8 = new TextDecoder("utf-8", { fatal: true });

export async function readJsonObject(request, maxBytes) {
  const mediaType = request.headers["content-type"]?.split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") throw new Problem(415, "Send JSON.");
  if (Number(request.headers["content-length"]) > maxBytes)
    throw new Problem(413, "Request exceeds the size limit.");

  const chunks = [];
  let size = 0;
  // Leave the socket open long enough to send a 413 if a streamed upload exceeds its limit.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) throw new Problem(413, "Request exceeds the size limit.");
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(utf8.decode(Buffer.concat(chunks, size)));
  } catch {
    throw new Problem(400, "Invalid JSON report.");
  }
  if (data === null || typeof data !== "object" || Array.isArray(data))
    throw new Problem(400, "Invalid JSON report.");
  return data;
}
