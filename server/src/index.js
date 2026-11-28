import "dotenv/config";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import cookieParser from "cookie-parser";
import { pool } from "./db.js";
import { sessao } from "./auth.js";
import authRoutes from "./routes/auth.js";
import utilizadoresRoutes from "./routes/utilizadores.js";
import projectosRoutes from "./routes/projectos.js";
import catalogoRoutes from "./routes/catalogo.js";
import waybackRoutes from "./routes/wayback.js";

const app = express();
const PORT = Number(process.env.PORT || 3001);
// No Render é preciso escutar em 0.0.0.0 (HOST=0.0.0.0); localmente só em 127.0.0.1.
const HOST = process.env.HOST || "127.0.0.1";
const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../dist");

app.disable("x-powered-by");
if (process.env.TRUST_PROXY) app.set("trust proxy", process.env.TRUST_PROXY);

app.use((_req, res, next) => {
    res.set({
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "strict-origin-when-cross-origin",
    });
    next();
});
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

// Pedidos que alteram dados têm de ser JSON (protecção adicional contra CSRF por formulários)
app.use("/api", (req, res, next) => {
    if (["POST", "PUT", "PATCH"].includes(req.method) && !req.is("application/json"))
        return res.status(415).json({ erro: "Content-Type deve ser application/json." });
    next();
});
app.use("/api", sessao);

app.get("/api/saude", async (_req, res) => {
    await pool.query("SELECT 1");
    res.json({ ok: true });
});
app.use("/api/auth", authRoutes);
app.use("/api/utilizadores", utilizadoresRoutes);
app.use("/api/projectos", projectosRoutes);
app.use("/api", catalogoRoutes);
app.use("/api", waybackRoutes);
app.use("/api", (_req, res) => res.status(404).json({ erro: "Recurso inexistente." }));

// Em produção a API também serve o frontend compilado (npm run build na raiz)
if (fs.existsSync(DIST)) {
    // ficheiros com hash (assets/) podem ficar em cache muito tempo; o resto revalida
    app.use(
        express.static(DIST, {
            index: false,
            setHeaders: (res, f) =>
                res.set("Cache-Control", f.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "public, max-age=3600"),
        })
    );
    app.get(/^\/(?!api\/).*/, (_req, res) => res.set("Cache-Control", "no-cache").sendFile(path.join(DIST, "index.html")));
}

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
    console.error(err);
    if (err.type === "entity.parse.failed") return res.status(400).json({ erro: "JSON inválido." });
    res.status(500).json({ erro: "Erro interno do servidor." });
});

app.listen(PORT, HOST, () => console.log(`API SIGPIP em http://${HOST}:${PORT}`));
