// Aplica, por ordem, os ficheiros server/db/NNN_*.sql ainda não aplicados.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "../src/db.js";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../db");
const files = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();

const c = await pool.connect();
try {
    await c.query("CREATE TABLE IF NOT EXISTS schema_migrations (versao text PRIMARY KEY, aplicada_em timestamptz NOT NULL DEFAULT now())");
    const done = new Set((await c.query("SELECT versao FROM schema_migrations")).rows.map((r) => r.versao));
    for (const f of files) {
        if (done.has(f)) continue;
        console.log(`→ a aplicar ${f}`);
        await c.query("BEGIN");
        try {
            await c.query(fs.readFileSync(path.join(dir, f), "utf8"));
            await c.query("INSERT INTO schema_migrations (versao) VALUES ($1)", [f]);
            await c.query("COMMIT");
        } catch (e) {
            await c.query("ROLLBACK");
            throw e;
        }
    }
    console.log("Base de dados actualizada.");
} finally {
    c.release();
    await pool.end();
}
