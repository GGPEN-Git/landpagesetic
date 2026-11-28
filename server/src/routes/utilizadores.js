import { Router } from "express";
import { q, audit } from "../db.js";
import { exigirPapel, hashPassword, publicUser, validarPassword } from "../auth.js";

const r = Router();
r.use(exigirPapel("admin"));

const PAPEIS = ["admin", "editor", "leitor"];
const txt = (v, max = 200) => (v === undefined || v === null ? null : String(v).trim().slice(0, max) || null);

r.get("/", async (_req, res) => {
    const { rows } = await q("SELECT * FROM utilizadores ORDER BY activo DESC, nome");
    res.json(rows.map(publicUser));
});

r.post("/", async (req, res) => {
    const b = req.body ?? {};
    const username = txt(b.username, 40);
    const nome = txt(b.nome);
    const papel = PAPEIS.includes(b.papel) ? b.papel : "leitor";
    if (!username || !/^[a-zA-Z0-9._-]{3,40}$/.test(username))
        return res.status(400).json({ erro: "Utilizador inválido (3–40 caracteres: letras, números, . _ -)." });
    if (!nome) return res.status(400).json({ erro: "Indique o nome." });
    const email = txt(b.email);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ erro: "Email inválido." });
    const err = validarPassword(b.password);
    if (err) return res.status(400).json({ erro: err });
    try {
        const { rows } = await q(
            `INSERT INTO utilizadores (username, nome, email, instituicao, papel, password_hash, mudar_password)
             VALUES ($1,$2,$3,$4,$5,$6,true) RETURNING *`,
            [username, nome, email, txt(b.instituicao), papel, await hashPassword(b.password)]
        );
        await audit(req, "criar", "utilizador", rows[0].id, { username, papel });
        res.status(201).json(publicUser(rows[0]));
    } catch (e) {
        if (e.code === "23505") return res.status(409).json({ erro: "Já existe um utilizador com esse nome ou email." });
        throw e;
    }
});

r.patch("/:id", async (req, res) => {
    const b = req.body ?? {};
    const self = req.params.id === req.user.id;
    if (self && (b.activo === false || (b.papel && b.papel !== "admin")))
        return res.status(400).json({ erro: "Não pode desactivar nem retirar o papel de administrador à sua própria conta." });
    if (b.papel !== undefined && !PAPEIS.includes(b.papel)) return res.status(400).json({ erro: "Papel inválido." });
    const email = b.email === undefined ? undefined : txt(b.email);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ erro: "Email inválido." });
    try {
        const { rows } = await q(
            `UPDATE utilizadores SET
                nome = COALESCE($2, nome),
                email = CASE WHEN $3::boolean THEN $4 ELSE email END,
                instituicao = CASE WHEN $5::boolean THEN $6 ELSE instituicao END,
                papel = COALESCE($7::papel, papel),
                activo = COALESCE($8, activo),
                bloqueado_ate = CASE WHEN $9::boolean THEN NULL ELSE bloqueado_ate END,
                actualizado_em = now()
             WHERE id = $1 RETURNING *`,
            [req.params.id, txt(b.nome), email !== undefined, email, b.instituicao !== undefined, txt(b.instituicao), b.papel ?? null, typeof b.activo === "boolean" ? b.activo : null, b.desbloquear === true]
        );
        if (!rows[0]) return res.status(404).json({ erro: "Utilizador não encontrado." });
        if (b.activo === false) await q("DELETE FROM sessoes WHERE utilizador_id = $1", [req.params.id]);
        await audit(req, "editar", "utilizador", req.params.id, { campos: Object.keys(b) });
        res.json(publicUser(rows[0]));
    } catch (e) {
        if (e.code === "23505") return res.status(409).json({ erro: "Esse email já está em uso." });
        if (e.code === "22P02") return res.status(404).json({ erro: "Utilizador não encontrado." });
        throw e;
    }
});

r.post("/:id/password", async (req, res) => {
    const err = validarPassword(req.body?.password);
    if (err) return res.status(400).json({ erro: err });
    const { rowCount } = await q(
        `UPDATE utilizadores SET password_hash = $2, mudar_password = true, tentativas_falhadas = 0, bloqueado_ate = NULL, actualizado_em = now()
         WHERE id = $1`,
        [req.params.id, await hashPassword(req.body.password)]
    ).catch((e) => (e.code === "22P02" ? { rowCount: 0 } : Promise.reject(e)));
    if (!rowCount) return res.status(404).json({ erro: "Utilizador não encontrado." });
    await q("DELETE FROM sessoes WHERE utilizador_id = $1", [req.params.id]);
    await audit(req, "redefinir_password", "utilizador", req.params.id);
    res.json({ ok: true });
});

export default r;
