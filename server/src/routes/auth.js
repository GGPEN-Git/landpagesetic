import { Router } from "express";
import bcrypt from "bcryptjs";
import { q, audit } from "../db.js";
import { criarSessao, terminarSessao, exigirLogin, hashPassword, limitarLogin, publicUser, validarPassword, verificarCredenciais } from "../auth.js";

const r = Router();

r.post("/login", limitarLogin, async (req, res) => {
    const username = String(req.body?.username ?? "").trim();
    const password = String(req.body?.password ?? "");
    if (!username || !password) return res.status(400).json({ erro: "Introduza o utilizador e a palavra-passe." });
    const v = await verificarCredenciais(username, password);
    if (v.erro) {
        await audit(req, "login_falhado", "utilizador", v.user?.id, { username, motivo: v.status });
        return res.status(v.status).json({ erro: v.erro });
    }
    await criarSessao(res, req, v.user.id);
    req.user = v.user;
    await audit(req, "login", "utilizador", v.user.id);
    res.json({ user: publicUser(v.user) });
});

r.post("/logout", async (req, res) => {
    if (req.user) await audit(req, "logout", "utilizador", req.user.id);
    await terminarSessao(req, res);
    res.json({ ok: true });
});

r.get("/me", exigirLogin, (req, res) => res.json({ user: publicUser(req.user) }));

r.post("/password", exigirLogin, async (req, res) => {
    const actual = String(req.body?.actual ?? "");
    const nova = String(req.body?.nova ?? "");
    if (!(await bcrypt.compare(actual, req.user.password_hash))) return res.status(400).json({ erro: "A palavra-passe actual está incorrecta." });
    const err = validarPassword(nova);
    if (err) return res.status(400).json({ erro: err });
    if (actual === nova) return res.status(400).json({ erro: "A nova palavra-passe deve ser diferente da actual." });
    await q("UPDATE utilizadores SET password_hash = $2, mudar_password = false, actualizado_em = now() WHERE id = $1", [req.user.id, await hashPassword(nova)]);
    // termina as outras sessões do utilizador
    await q("DELETE FROM sessoes WHERE utilizador_id = $1", [req.user.id]);
    await criarSessao(res, req, req.user.id);
    await audit(req, "mudar_password", "utilizador", req.user.id);
    res.json({ ok: true });
});

// O próprio utilizador altera o nome que aparece no cabeçalho
r.patch("/perfil", exigirLogin, async (req, res) => {
    const nome = String(req.body?.nome ?? "").trim().replace(/\s+/g, " ");
    if (nome.length < 2 || nome.length > 120) return res.status(400).json({ erro: "Indique um nome entre 2 e 120 caracteres." });
    const { rows } = await q("UPDATE utilizadores SET nome = $2, actualizado_em = now() WHERE id = $1 RETURNING *", [req.user.id, nome]);
    await audit(req, "editar_perfil", "utilizador", req.user.id, { nome });
    res.json({ user: publicUser(rows[0]) });
});

export default r;
