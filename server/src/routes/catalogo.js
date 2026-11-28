// Estradas monitorizadas, imagens de satélite e auditoria
import { Router } from "express";
import { q, audit } from "../db.js";
import { exigirLogin, exigirPapel } from "../auth.js";

const r = Router();
r.use(exigirLogin);

r.get("/estradas", async (_req, res) => {
    const { rows } = await q(
        `SELECT e.id, e.nome, e.camadas, e.extra, e.projecto_id,
                COALESCE(array_agg(i.id ORDER BY i.data_aquisicao) FILTER (WHERE i.id IS NOT NULL), '{}') AS imagens
         FROM estradas e LEFT JOIN imagens i ON i.estrada_id = e.id
         WHERE e.activo GROUP BY e.id ORDER BY e.ordem, e.nome`
    );
    res.json(rows);
});

r.get("/classificacoes", async (_req, res) => {
    const { rows } = await q("SELECT nome FROM classificacoes WHERE activo ORDER BY ordem, nome");
    res.json(rows.map((r) => r.nome));
});

r.get("/imagens", async (_req, res) => {
    const { rows } = await q(
        `SELECT i.id, i.rotulo AS label, to_char(i.data_aquisicao, 'YYYY-MM-DD') AS date, i.url, i.estrada_id AS project,
                i.fornecedor, i.resolucao_m, i.nota AS note
         FROM imagens i ORDER BY i.data_aquisicao DESC`
    );
    res.json(rows);
});

r.post("/imagens", exigirPapel("admin", "editor"), async (req, res) => {
    const b = req.body ?? {};
    const id = String(b.id ?? "").trim();
    const url = String(b.url ?? "").trim();
    if (!/^[A-Za-z0-9_-]{3,120}$/.test(id)) return res.status(400).json({ erro: "Identificador inválido (nome do serviço)." });
    if (!/^https:\/\/[^\s]+\/ImageServer\/?$/i.test(url)) return res.status(400).json({ erro: "O URL deve ser um ImageServer (https://…/ImageServer)." });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.date ?? ""))) return res.status(400).json({ erro: "Data de aquisição inválida." });
    if (!String(b.label ?? "").trim()) return res.status(400).json({ erro: "Indique um rótulo." });
    try {
        await q(
            `INSERT INTO imagens (id, estrada_id, rotulo, data_aquisicao, url, fornecedor, resolucao_m, nota)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [id, b.project || null, String(b.label).trim().slice(0, 200), b.date, url.replace(/\/$/, ""), b.fornecedor || null, b.resolucao_m || null, b.note || null]
        );
    } catch (e) {
        if (e.code === "23505") return res.status(409).json({ erro: "Já existe uma imagem com esse identificador." });
        if (e.code === "23503") return res.status(400).json({ erro: "Estrada desconhecida." });
        throw e;
    }
    await audit(req, "criar", "imagem", id, { url });
    res.status(201).json({ ok: true });
});

r.delete("/imagens/:id", exigirPapel("admin"), async (req, res) => {
    const { rowCount } = await q("DELETE FROM imagens WHERE id = $1", [req.params.id]);
    if (!rowCount) return res.status(404).json({ erro: "Imagem não encontrada." });
    await audit(req, "eliminar", "imagem", req.params.id);
    res.json({ ok: true });
});

r.get("/auditoria", exigirPapel("admin"), async (req, res) => {
    const limite = Math.min(Number(req.query.limite) || 200, 1000);
    const { rows } = await q(
        `SELECT id, em, username, accao, entidade, entidade_id, detalhes, host(ip) AS ip FROM auditoria ORDER BY em DESC LIMIT $1`,
        [limite]
    );
    res.json(rows);
});

export default r;
