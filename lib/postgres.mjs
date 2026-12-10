import pg from "pg";

const indexedFields = new Set(["owner", "finder", "scope", "bucket"]);
// Serialization failures, deadlocks, and competing unique reservations can be retried.
const retryableSqlStates = new Set(["40001", "40P01", "23505"]);
const maxRetries = 4;

function bufferedTransaction(client) {
  const pending = new Map();

  // A read must see earlier writes in the same transaction. Batch the remaining
  // writes just before commit, and let PostgreSQL enforce reservation uniqueness.
  async function flush() {
    if (!pending.size) return;
    await client.query(
      `INSERT INTO foundry_records (collection, id, payload)
       SELECT collection, payload->>'id', payload
       FROM jsonb_to_recordset($1::jsonb) AS rows(collection text, payload jsonb)
       ON CONFLICT (collection, id) DO UPDATE SET payload = excluded.payload`,
      [JSON.stringify([...pending.values()])],
    );
    pending.clear();
  }

  async function readPayloads(sql, parameters) {
    await flush();
    const { rows } = await client.query(sql, parameters);
    return rows.map(row => row.payload);
  }

  const records = {
    async get(collection, id) {
      const [record] = await readPayloads(
        "SELECT payload FROM foundry_records WHERE collection = $1 AND id = $2",
        [collection, id],
      );
      return record;
    },
    find(collection, field, value) {
      if (!indexedFields.has(field)) throw new Error("Unsupported lookup field");
      return readPayloads(
        `SELECT payload FROM foundry_records
         WHERE collection = $1 AND payload->>'${field}' = $2`,
        [collection, value],
      );
    },
    candidates(bucket, first, last) {
      return readPayloads(
        `SELECT payload FROM foundry_records
         WHERE collection = 'reports' AND payload->>'state' = 'open'
           AND payload->>'bucket' = $1
           AND (payload->>'when') COLLATE "C" BETWEEN $2 AND $3`,
        [bucket, first, last],
      );
    },
    put(collection, row) {
      pending.set(collection + "/" + row.id, { collection, payload: structuredClone(row) });
    },
  };
  return { records, flush };
}

export function postgresStore(connectionString) {
  if (!connectionString) throw new Error("DATABASE_URL is required.");
  const pool = new pg.Pool({
    connectionString,
    max: 4,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 10_000,
    allowExitOnIdle: true,
  });

  return {
    close: () => pool.end(),
    async run(work) {
      for (let attempt = 0; ; attempt++) {
        const client = await pool.connect();
        let discard = false;
        try {
          await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
          const { records, flush } = bufferedTransaction(client);
          const result = await work(records);
          await flush();
          await client.query("COMMIT");
          return result;
        } catch (error) {
          try {
            await client.query("ROLLBACK");
          } catch {
            discard = true;
          }
          if (!retryableSqlStates.has(error.code) || attempt >= maxRetries) throw error;
        } finally {
          client.release(discard);
        }

        const backoffMs = (10 + Math.random() * 10) * 2 ** attempt;
        await new Promise(resolve => setTimeout(resolve, backoffMs));
      }
    },
  };
}
