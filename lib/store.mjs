import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

// Local transactions run in order and publish a new snapshot only after the write succeeds.
export function localStore(file, initialData) {
  let queue = Promise.resolve();
  let data = initialData;
  async function execute(work) {
    if (!data) {
      try {
        data = file ? JSON.parse(await readFile(file, "utf8")) : {};
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        data = {};
      }
    }
    const next = { ...data };
    const changed = new Set();
    function writable(collection) {
      if (!changed.has(collection)) {
        next[collection] = { ...next[collection] };
        changed.add(collection);
      }
      return next[collection];
    }
    const result = await work({
      all: async collection => Object.values(next[collection] ?? {}).map(row=>structuredClone(row)),
      remove(collection,id) {
        delete writable(collection)[id];
      },
      get: async (collection, id) => structuredClone(next[collection]?.[id]),
      find: async (collection, field, value) =>
        Object.values(next[collection] ?? {})
          .filter((row) => row[field] === value)
          .map((row) => structuredClone(row)),
      put(collection, row) {
        writable(collection)[row.id] = structuredClone(row);
      },
    });
    if (changed.size && file) {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file + ".tmp", JSON.stringify(next), { mode: 0o600 });
      await rename(file + ".tmp", file);
    }
    if (changed.size) data = next;
    return result;
  }
  return {
    snapshot: () => structuredClone(data ?? {}),
    run(work) {
      const result = queue.then(() => execute(work));
      // Only the caller receives a failure. Later transactions must still run.
      queue = result.then(() => undefined, () => undefined);
      return result;
    },
  };
}

let cachedToken;
export async function cloudToken() {
  if (cachedToken && cachedToken.until > Date.now()) return cachedToken.value;
  const response = await fetch(
    "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
    {
      headers: { "Metadata-Flavor": "Google" },
      signal: AbortSignal.timeout(4000),
    },
  );
  if (!response.ok) throw new Error("Cloud service identity unavailable");
  const { access_token, expires_in } = await response.json();
  cachedToken = {
    value: access_token,
    until: Date.now() + (expires_in - 60) * 1000,
  };
  return access_token;
}

function decodeDocument(document) {
  const payload = document?.fields?.payload;
  return payload ? JSON.parse(payload.stringValue) : undefined;
}

// Overlay staged writes so repeated queries see inserts and changed indexed fields.
function mergeQueryResults(rows, writes, collection, field, value) {
  const records = new Map();
  for (const { document } of rows) {
    if (!document) continue;
    const record = decodeDocument(document);
    records.set(record.id, record);
  }
  for (const pending of writes.values()) {
    if (pending.collection !== collection) continue;
    const { row } = pending;
    if (row[field] === value) records.set(row.id, structuredClone(row));
    else records.delete(row.id);
  }
  return [...records.values()];
}

// Store the structured payload alongside equality-indexed fields. No client has direct DB access.
export function firestoreStore(
  project,
  { token = cloudToken, request = fetch } = {},
) {
  const root = "projects/" + project + "/databases/(default)/documents";
  const base = "https://firestore.googleapis.com/v1/" + root;
  async function api(path, options = {}) {
    const response = await request(base + path, {
      method: options.method ?? "POST",
      headers: {
        Authorization: "Bearer " + (await token()),
        "Content-Type": "application/json",
      },
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 404 && options.allowMissing) return undefined;
    const body = await response.json();
    if (!response.ok)
      throw Object.assign(new Error("Case storage unavailable"), {
        cloudCode: body.error?.status,
      });
    return body;
  }
  return {
    async run(work) {
      for (let attempt = 0; ; attempt++) {
        const { transaction } = await api(":beginTransaction", { body: {} });
        const writes = new Map();
        try {
          const result = await work({
            async all(collection) {
              const rows = await api(":runQuery",{body:{transaction,structuredQuery:{
                from:[{collectionId:"foundry_"+collection}]
              }}});
              return rows.filter(r=>r.document).map(r=>decodeDocument(r.document));
            },
            remove(collection,id) {
              writes.set(collection+"/"+id,{remove:true});
            },
            async get(collection, id) {
              const key = collection + "/" + id;
              if (writes.has(key)) return structuredClone(writes.get(key).row);
              return decodeDocument(
                await api(
                  "/foundry_" +
                    key +
                    "?transaction=" +
                    encodeURIComponent(transaction),
                  { method: "GET", allowMissing: true },
                ),
              );
            },
            async find(collection, field, value) {
              const rows = await api(":runQuery", {
                body: {
                  transaction,
                  structuredQuery: {
                    from: [{ collectionId: "foundry_" + collection }],
                    where: {
                      fieldFilter: {
                        field: { fieldPath: field },
                        op: "EQUAL",
                        value: { stringValue: value },
                      },
                    },
                  },
                },
              });
              return mergeQueryResults(rows, writes, collection, field, value);
            },
            put(collection, row) {
              writes.set(collection + "/" + row.id, { collection, row: structuredClone(row) });
            },
          });
          const encoded = [...writes.entries()].map(([key, { row, remove }]) => {
            if (remove) return {delete:root+"/foundry_"+key};
            const fields = { payload: { stringValue: JSON.stringify(row) } };
            for (const name of ["owner", "finder", "bucket", "scope"])
              if (row[name]) fields[name] = { stringValue: row[name] };
            return { update: { name: root + "/foundry_" + key, fields } };
          });
          await api(":commit", { body: { transaction, writes: encoded } });
          return result;
        } catch (error) {
          await api(":rollback", { body: { transaction } }).catch(rollbackError => {
            console.warn("foundry.firestore.rollback", rollbackError.cloudCode ?? rollbackError.name);
          });
          if (error.cloudCode !== "ABORTED" || attempt >= 4) throw error;
          await new Promise((resolve) =>
            setTimeout(resolve, 30 * 2 ** attempt + Math.random() * 30),
          );
        }
      }
    },
  };
}
