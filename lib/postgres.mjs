import pg from "pg";

const fields = new Set(["owner", "finder", "scope", "bucket"]);
export function postgresStore(connectionString) {
  if (!connectionString) throw new Error("DATABASE_URL is required.");
  const pool = new pg.Pool({ connectionString, max: 4, connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000, allowExitOnIdle: true });
  return {
    close: () => pool.end(),
    async run(work) {
      for (let attempt = 0; ; attempt++) {
        const client = await pool.connect();
        const pending = new Map();
        let discard = false;
        async function flush() {
          if (!pending.size) return;
          await client.query(`INSERT INTO foundry_records (collection,id,payload)
            SELECT collection,payload->>'id',payload FROM jsonb_to_recordset($1::jsonb)
            AS rows(collection text,payload jsonb)
            ON CONFLICT (collection,id) DO UPDATE SET payload=excluded.payload`,
            [JSON.stringify([...pending.values()])]);
          pending.clear();
        }
        async function rows(sql, params) {
          await flush();
          return (await client.query(sql, params)).rows.map((row) => row.payload);
        }
        try {
          await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
          const result = await work({
            async get(collection, id) {
              return (await rows("SELECT payload FROM foundry_records WHERE collection=$1 AND id=$2", [collection,id]))[0];
            },
            find(collection, field, value) {
              if (!fields.has(field)) throw new Error("Unsupported lookup field");
              return rows(`SELECT payload FROM foundry_records WHERE collection=$1 AND payload->>'${field}'=$2`, [collection,value]);
            },
            candidates(bucket, first, last) {
              return rows(`SELECT payload FROM foundry_records WHERE collection='reports'
                AND payload->>'state'='open' AND payload->>'bucket'=$1
                AND (payload->>'when') COLLATE "C" BETWEEN $2 AND $3`, [bucket,first,last]);
            },
            put(collection, row) {
              pending.set(collection + "/" + row.id, { collection, payload: structuredClone(row) });
            },
          });
          await flush();
          await client.query("COMMIT");
          return result;
        } catch (error) {
          try { await client.query("ROLLBACK"); } catch { discard = true; }
          if (!["40001","40P01","23505"].includes(error.code) || attempt >= 4) throw error;
        } finally { client.release(discard); }
        await new Promise((done) => setTimeout(done, (10 + Math.random() * 10) * 2 ** attempt));
      }
    },
  };
}
