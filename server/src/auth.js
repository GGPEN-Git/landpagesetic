import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { q } from "./db.js";

export const COOKIE = "sigpip_sessao";
const SESSAO_HORAS = Number(process.env.SESSAO_HORAS || 8);
const MAX_TENTATIVAS = 5;
const BLOQUEIO_MIN = 15;

export const hashPassword = (p) => bcrypt.hash(p, 12);

/** Regras mínimas: 10+ caracteres, com letras e números. */
export function validarPassword(p) {
    if (typeof p !== "string" || p.length < 10) return "A palavra-passe deve ter pelo menos 10 caracteres.";
    if (p.length > 200) return "Palavra-passe demasiado longa.";
    if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return "A palavra-passe deve ter letras e números.";
    return null;
}

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

// hash fictício para igualar o tempo de resposta quando o utilizador não existe
const HASH_FICTICIO = bcrypt.hashSync("sigpip-utilizador-inexistente", 12);

/** Valida credenciais. Devolve { user } ou { erro, status }. */
export async function verificarCredenciais(username, password) {
    const { rows } = await q("SELECT * FROM utilizadores WHERE username = $1", [username]);
    const u = rows[0];
    if (!u) {
        await bcrypt.compare(password, HASH_FICTICIO);
        return { erro: "Utilizador ou palavra-passe incorrectos.", status: 401 };
    }
    if (u.bloqueado_ate && new Date(u.bloqueado_ate) > new Date()) {
        const min = Math.ceil((new Date(u.bloqueado_ate) - new Date()) / 60000);
        return { erro: `Conta bloqueada temporariamente por tentativas falhadas. Tente daqui a ${min} min.`, status: 423, user: u };
    }
    const ok = await bcrypt.compare(password, u.password_hash);
    if (!ok) {
        const n = u.tentativas_falhadas + 1;
        const bloquear = n >= MAX_TENTATIVAS;
        await q(
            `UPDATE utilizadores SET tentativas_falhadas = $2::int,
                    bloqueado_ate = CASE WHEN $3::boolean THEN now() + make_interval(mins => $4::int) ELSE NULL END
             WHERE id = $1`,
            [u.id, bloquear ? 0 : n, bloquear, BLOQUEIO_MIN]
        );
        if (bloquear) return { erro: `Demasiadas tentativas falhadas. Conta bloqueada durante ${BLOQUEIO_MIN} min.`, status: 423, user: u };
        return { erro: "Utilizador ou palavra-passe incorrectos.", status: 401, user: u };
    }
    if (!u.activo) return { erro: "Conta desactivada. Contacte o administrador.", status: 403, user: u };
    await q("UPDATE utilizadores SET tentativas_falhadas = 0, bloqueado_ate = NULL, ultimo_login = now() WHERE id = $1", [u.id]);
    return { user: u };
}

export async function criarSessao(res, req, userId) {
    const token = crypto.randomBytes(32).toString("base64url");
    await q(
        `INSERT INTO sessoes (token_hash, utilizador_id, expira_em, ip, user_agent)
         VALUES ($1, $2, now() + make_interval(hours => $3), $4, $5)`,
        [sha256(token), userId, SESSAO_HORAS, req.ip, (req.get("user-agent") || "").slice(0, 300)]
    );
    res.cookie(COOKIE, token, {
        httpOnly: true,
        sameSite: "strict",
        secure: process.env.NODE_ENV === "production",
        maxAge: SESSAO_HORAS * 3600 * 1000,
        path: "/",
    });
}

export async function terminarSessao(req, res) {
    const t = req.cookies?.[COOKIE];
    if (t) await q("DELETE FROM sessoes WHERE token_hash = $1", [sha256(t)]);
    res.clearCookie(COOKIE, { path: "/" });
}

export const publicUser = (u) => ({
    id: u.id,
    username: u.username,
    nome: u.nome,
    email: u.email,
    instituicao: u.instituicao,
    papel: u.papel,
    activo: u.activo,
    mudar_password: u.mudar_password,
    ultimo_login: u.ultimo_login,
    criado_em: u.criado_em,
});

/** Middleware: carrega o utilizador da sessão (se existir). */
export async function sessao(req, _res, next) {
    const t = req.cookies?.[COOKIE];
    if (!t) return next();
    try {
        const { rows } = await q(
            `SELECT u.* FROM sessoes s JOIN utilizadores u ON u.id = s.utilizador_id
             WHERE s.token_hash = $1 AND s.expira_em > now() AND u.activo`,
            [sha256(t)]
        );
        if (rows[0]) req.user = rows[0];
        next();
    } catch (e) {
        next(e);
    }
}

export function exigirLogin(req, res, next) {
    if (!req.user) return res.status(401).json({ erro: "Sessão inválida ou expirada." });
    next();
}

export const exigirPapel =
    (...papeis) =>
    (req, res, next) => {
        if (!req.user) return res.status(401).json({ erro: "Sessão inválida ou expirada." });
        if (!papeis.includes(req.user.papel)) return res.status(403).json({ erro: "Não tem permissão para esta operação." });
        next();
    };

/** Limita tentativas de login por IP (memória do processo). */
const tentativasIp = new Map();
export function limitarLogin(req, res, next) {
    const agora = Date.now();
    const janela = 10 * 60 * 1000;
    const lista = (tentativasIp.get(req.ip) || []).filter((t) => agora - t < janela);
    if (lista.length >= 20) return res.status(429).json({ erro: "Demasiadas tentativas. Aguarde alguns minutos." });
    lista.push(agora);
    tentativasIp.set(req.ip, lista);
    next();
}

/** Limpeza periódica de sessões expiradas. */
setInterval(() => q("DELETE FROM sessoes WHERE expira_em < now()").catch(() => undefined), 3600 * 1000).unref();
