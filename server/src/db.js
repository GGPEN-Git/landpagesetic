import "dotenv/config";
import pg from "pg";

// numeric/date como string -> converter de forma explícita onde for preciso
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v))); // numeric
pg.types.setTypeParser(1082, (v) => v); // date -> 'YYYY-MM-DD'

// No Render (ou outro alojamento) usa-se DATABASE_URL; localmente as variáveis PG*.
// PGSSL=require activa TLS (necessário para ligações externas ao Postgres do Render).
const ssl = process.env.PGSSL === "require" ? { rejectUnauthorized: false } : undefined;
export const pool = new pg.Pool(
    process.env.DATABASE_URL
        ? { connectionString: process.env.DATABASE_URL, ssl, max: 10 }
        : {
              host: process.env.PGHOST || "127.0.0.1",
              port: Number(process.env.PGPORT || 5433),
              database: process.env.PGDATABASE || "sigpip",
              user: process.env.PGUSER || "sigpip",
              password: process.env.PGPASSWORD,
              ssl,
              max: 10,
          }
);

export const q = (text, params) => pool.query(text, params);

export async function tx(fn) {
    const c = await pool.connect();
    try {
        await c.query("BEGIN");
        const r = await fn(c);
        await c.query("COMMIT");
        return r;
    } catch (e) {
        await c.query("ROLLBACK");
        throw e;
    } finally {
        c.release();
    }
}

export async function audit(req, accao, entidade, entidadeId, detalhes) {
    try {
        await q(
            `INSERT INTO auditoria (utilizador_id, username, accao, entidade, entidade_id, detalhes, ip)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [req?.user?.id ?? null, req?.user?.username ?? detalhes?.username ?? null, accao, entidade ?? null, entidadeId ?? null, detalhes ?? null, req?.ip ?? null]
        );
    } catch (e) {
        console.error("auditoria:", e.message);
    }
}
