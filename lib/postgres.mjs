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
            all(collection) {
              return rows("SELECT payload FROM foundry_records WHERE collection=$1",[collection]);
            },
            async remove(collection,id) {
              await flush();
              await client.query("DELETE FROM foundry_records WHERE collection=$1 AND id=$2",[collection,id]);
            },
            async get(collection, id) {
              return (await rows("SELECT payload FROM foundry_records WHERE collection=$1 AND id=$2", [collection,id]))[0];
            },
            async getMany(collection, ids) {
              if (!ids.length) return [];
              const found = new Map((await rows("SELECT payload FROM foundry_records WHERE collection=$1 AND id=ANY($2::text[])",
                [collection, ids])).map(row => [row.id, row]));
              return ids.map(id => found.get(id));
            },
            async recentReportCount(owner, cutoff) {
              await flush();
              const result = await client.query(`SELECT count(*)::int AS count FROM foundry_records
                WHERE collection='reports' AND payload->>'scope'='campus'
                AND payload->>'owner'=$1 AND (payload->>'created')::bigint > $2`, [owner, cutoff]);
              return result.rows[0].count;
            },
            async campusActivity() {
              await flush();
              const counts = await client.query(`SELECT
                count(*) FILTER (WHERE payload->>'state'='open')::int AS open,
                count(*) FILTER (WHERE payload->>'state'='recovered' AND payload->>'kind'='found')::int AS recovered
                FROM foundry_records WHERE collection='reports' AND payload->>'scope'='campus'`);
              const recent = await client.query(`SELECT payload->>'category' AS category,
                payload->>'kind' AS kind, payload->>'state' AS state,
                payload->'created' AS created, payload->'recoveredAt' AS "recoveredAt"
                FROM foundry_records WHERE collection='reports' AND payload->>'scope'='campus'
                AND (payload->>'state'<>'recovered' OR (payload->>'kind'='found' AND payload ? 'recoveredAt'))
                ORDER BY coalesce(payload->>'recoveredAt',payload->>'created')::bigint DESC, id LIMIT 3`);
              return { ...counts.rows[0], recent: recent.rows };
            },
            recentReviewEvents() {
              return rows("SELECT payload FROM foundry_records WHERE collection='reviewEvents' ORDER BY (payload->>'at')::bigint DESC,id DESC LIMIT 50");
            },
            reviewMatches() {
              return rows(`SELECT payload FROM foundry_records WHERE collection='matches'
                AND payload->>'scope'='campus' AND payload->>'state'='review'
                ORDER BY (payload->>'created')::bigint, id LIMIT 50`);
            },
            matchesForLost(id) {
              return rows("SELECT payload FROM foundry_records WHERE collection='matches' AND payload->>'lost'=$1", [id]);
            },
            matchesForFound(id) {
              return rows("SELECT payload FROM foundry_records WHERE collection='matches' AND payload->>'found'=$1", [id]);
            },
            async historyPage(user, {kind, number, size}) {
              await flush();
              const reportFilter = "collection='reports' AND payload->>'scope'='campus' AND payload->>'owner'=$1";
              const matchFilter = "collection='matches' AND payload->>'scope'='campus' AND (payload->>'owner'=$1 OR payload->>'finder'=$1)";
              const {rows:[totals]} = await client.query(`SELECT
                (SELECT count(*)::int FROM foundry_records WHERE ${reportFilter}) AS reports,
                count(*)::int AS matches, count(*) FILTER (WHERE payload->>'state'='candidate'
                  AND payload->>'owner'=$1 AND payload->>'hasIdentifyingDetail'='true')::int AS alerts
                FROM foundry_records WHERE ${matchFilter}`, [user]);
              const offset = Math.min(number, Math.max(0,Math.ceil(totals[kind]/size)-1))*size;
              const page = await client.query(`
                (SELECT 'reports' AS part,payload FROM foundry_records WHERE ${reportFilter}
                  ORDER BY (payload->>'created')::bigint DESC,id LIMIT $2 OFFSET $3)
                UNION ALL
                (SELECT 'matches',payload FROM foundry_records WHERE ${matchFilter}
                  ORDER BY (payload->>'hasIdentifyingDetail')::boolean DESC NULLS LAST,
                    jsonb_array_length(payload->'reasons') DESC, (payload->>'sharedCount')::int DESC NULLS LAST,
                    (payload->>'created')::bigint DESC, payload->>'title', id LIMIT $2 OFFSET $4)
                UNION ALL
                (SELECT 'latest',payload FROM foundry_records WHERE ${matchFilter}
                  AND payload->>'state'='recovered' AND payload ? 'recoveredAt'
                  ORDER BY (payload->>'recoveredAt')::bigint DESC LIMIT 1)`,
                [user,size,kind==="reports"?offset:0,kind==="matches"?offset:0]);
              const part = name => page.rows.filter(r => r.part === name).map(r=>r.payload);
              return { totals, reports:part("reports"), matches:part("matches"), latest:part("latest")[0] };
            },
            async deskHistory(user, finder, scope) {
              await flush();
              const result = await client.query(`SELECT collection,payload FROM foundry_records
                WHERE collection='reports' AND payload->>'owner'=$1 AND payload->>'scope'=$3
                UNION ALL
                SELECT collection,payload FROM foundry_records
                WHERE collection='matches' AND payload->>'scope'=$3
                AND (payload->>'owner'=$1 OR payload->>'finder'=$2)`, [user, finder, scope]);
              return {
                reports: result.rows.filter(row => row.collection === "reports").map(row => row.payload),
                matches: result.rows.filter(row => row.collection === "matches").map(row => row.payload),
              };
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
