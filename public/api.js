// Cache validators belong to the response they describe, including its page and session.
export function createApi(historyPage, request = fetch) {
  const tags = new WeakMap();
  return async function api(path, data, previous, authorization) {
    const tag = previous && tags.get(previous);
    const headers = {};
    const write = data !== undefined;
    if (tag) headers["If-None-Match"] = tag;
    if (path === "desk") headers["X-Foundry-Page"] = historyPage();
    if (write) headers["Content-Type"] = "application/json";
    if (authorization) headers.Authorization = authorization;
    const response = await request("/api/" + path, {
      method: write ? "POST" : "GET",
      cache: "no-store",
      headers,
      body: write ? JSON.stringify(data) : undefined,
      signal: AbortSignal.timeout(write ? 20000 : 12000),
    });
    if (tag && response.status === 304) return previous;
    const result = await readResponse(response, path === "staff/reviews" || path === "staff/history");
    const nextTag = response.headers.get("ETag");
    if (nextTag) tags.set(result, nextTag);
    return result;
  };
}

async function readResponse(response, expectsList) {
  let body;
  try {
    body = await response.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  if (!body || typeof body !== "object" || Array.isArray(body) !== (response.ok && expectsList)) {
    // HTML proxy errors and interrupted success responses cannot confirm a write.
    throw Object.assign(new Error("The desk returned an unreadable response. Please retry."), {
      status: response.ok ? 502 : response.status,
    });
  }
  if (!response.ok) {
    const message = typeof body.error === "string" ? body.error : "Request failed. Try again.";
    throw Object.assign(new Error(message), {status:response.status});
  }
  return body;
}

export function uncertainResponse(error) {
  return error.name === "TimeoutError" || error.name === "AbortError" ||
    error instanceof TypeError || error.status >= 500;
}
