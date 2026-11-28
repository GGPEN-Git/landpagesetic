import { Router } from "express";
import { q, audit } from "../db.js";
import { exigirLogin, exigirPapel } from "../auth.js";

const r = Router();
r.use(exigirLogin);

const ESTADOS = ["EM_CARACTERIZACAO", "AGUARDA_CONTRATO", "EM_EXECUCAO", "CONCLUIDO", "SUSPENSO", "OUTRO"];
const MOEDAS = ["AOA", "USD", "EUR"];

const SELECT = `
SELECT p.id, p.nome, p.descricao, p.classificacao, p.natureza, p.provincia, p.municipio, p.comuna, p.abrangencia,
       p.estado, p.custo, p.moeda, p.data_inicio, p.data_fim, p.extensao_km, p.empreiteiro, p.fiscalizacao,
       p.relatorio_url, p.origem, p.sigpip_id,
       ST_X(p.geom) AS lon, ST_Y(p.geom) AS lat,
       CASE WHEN p.tracado IS NULL THEN NULL ELSE ST_AsGeoJSON(p.tracado, 6)::json -> 'coordinates' END AS tracado,
       p.criado_em, p.actualizado_em, uc.nome AS criado_por, ua.nome AS actualizado_por
FROM projectos p
LEFT JOIN utilizadores uc ON uc.id = p.criado_por
LEFT JOIN utilizadores ua ON ua.id = p.actualizado_por`;

/** Valida e normaliza o corpo do pedido. Devolve { dados } ou { erros }. */
function validar(b = {}) {
    const erros = [];
    const t = (v, max = 500) => (v === undefined || v === null ? null : String(v).trim().slice(0, max) || null);
    const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));
    const data = (v) => {
        const s = t(v, 10);
        if (!s) return null;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(Date.parse(s))) {
            erros.push(`Data inválida: ${s}`);
            return null;
        }
        return s;
    };
    const d = {
        nome: t(b.nome, 300),
        descricao: t(b.descricao, 4000),
        classificacao: t(b.classificacao, 120),
        natureza: t(b.natureza, 120),
        provincia: t(b.provincia, 120),
        municipio: t(b.municipio, 120),
        comuna: t(b.comuna, 120),
        abrangencia: t(b.abrangencia, 120),
        estado: ESTADOS.includes(b.estado) ? b.estado : null,
        custo: num(b.custo),
        moeda: MOEDAS.includes(b.moeda) ? b.moeda : "AOA",
        data_inicio: data(b.data_inicio),
        data_fim: data(b.data_fim),
        extensao_km: num(b.extensao_km),
        empreiteiro: t(b.empreiteiro, 200),
        fiscalizacao: t(b.fiscalizacao, 200),
        relatorio_url: t(b.relatorio_url, 1000),
        lon: num(b.lon),
        lat: num(b.lat),
        tracado: Array.isArray(b.tracado) && b.tracado.length > 1 ? b.tracado : null,
    };
    if (!d.nome) erros.push("Indique o nome do projecto.");
    if (!d.provincia) erros.push("Seleccione a província.");
    if (!d.estado) erros.push("Estado de execução inválido.");
    if (d.custo !== null && (!isFinite(d.custo) || d.custo < 0)) erros.push("O custo deve ser um número não negativo.");
    if (d.extensao_km !== null && (!isFinite(d.extensao_km) || d.extensao_km < 0)) erros.push("A extensão deve ser um número não negativo.");
    if (d.data_inicio && d.data_fim && d.data_fim < d.data_inicio) erros.push("A data de fim é anterior à data de início.");
    if (d.relatorio_url && !/^https?:\/\//i.test(d.relatorio_url)) erros.push("O link do relatório deve começar por http:// ou https://");
    // Angola (com margem): lon 11..25, lat -19..-4
    if (!isFinite(d.lon) || !isFinite(d.lat) || d.lon === null || d.lat === null) erros.push("Marque a localização no mapa.");
    else if (d.lon < 11 || d.lon > 25 || d.lat < -19 || d.lat > -4) erros.push("A localização está fora de Angola.");
    if (d.tracado && !d.tracado.every((p) => Array.isArray(p) && p.length >= 2 && p.every((x) => isFinite(x))))
        erros.push("Traçado inválido.");
    if (d.tracado && d.tracado.length > 5000) erros.push("Traçado com demasiados vértices.");
    return erros.length ? { erros } : { dados: d };
}

const lineWkt = (pts) => (pts ? `LINESTRING(${pts.map(([x, y]) => `${Number(x)} ${Number(y)}`).join(",")})` : null);

r.get("/", async (_req, res) => {
    const { rows } = await q(`${SELECT} ORDER BY p.nome`);
    res.json(rows);
});

r.get("/:id", async (req, res) => {
    const { rows } = await q(`${SELECT} WHERE p.id = $1`, [req.params.id]).catch((e) => (e.code === "22P02" ? { rows: [] } : Promise.reject(e)));
    if (!rows[0]) return res.status(404).json({ erro: "Projecto não encontrado." });
    res.json(rows[0]);
});

r.post("/", exigirPapel("admin", "editor"), async (req, res) => {
    const v = validar(req.body);
    if (v.erros) return res.status(400).json({ erro: v.erros.join(" "), erros: v.erros });
    const d = v.dados;
    const { rows } = await q(
        `INSERT INTO projectos (nome, descricao, classificacao, natureza, provincia, municipio, comuna, abrangencia, estado, custo, moeda,
                                data_inicio, data_fim, extensao_km, empreiteiro, fiscalizacao, relatorio_url, geom, tracado,
                                origem, criado_por, actualizado_por)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,
                 ST_SetSRID(ST_MakePoint($18,$19),4326), ST_GeomFromText($20,4326), 'cadastro', $21, $21)
         RETURNING id`,
        [d.nome, d.descricao, d.classificacao, d.natureza, d.provincia, d.municipio, d.comuna, d.abrangencia, d.estado, d.custo, d.moeda,
         d.data_inicio, d.data_fim, d.extensao_km, d.empreiteiro, d.fiscalizacao, d.relatorio_url, d.lon, d.lat, lineWkt(d.tracado), req.user.id]
    );
    await audit(req, "criar", "projecto", rows[0].id, { nome: d.nome });
    const out = await q(`${SELECT} WHERE p.id = $1`, [rows[0].id]);
    res.status(201).json(out.rows[0]);
});

r.put("/:id", exigirPapel("admin", "editor"), async (req, res) => {
    const v = validar(req.body);
    if (v.erros) return res.status(400).json({ erro: v.erros.join(" "), erros: v.erros });
    const d = v.dados;
    const { rowCount } = await q(
        `UPDATE projectos SET nome=$2, descricao=$3, classificacao=$4, natureza=$5, provincia=$6, municipio=$7, comuna=$8, abrangencia=$9,
                estado=$10, custo=$11, moeda=$12, data_inicio=$13, data_fim=$14, extensao_km=$15, empreiteiro=$16, fiscalizacao=$17,
                relatorio_url=$18, geom=ST_SetSRID(ST_MakePoint($19,$20),4326), tracado=ST_GeomFromText($21,4326),
                actualizado_por=$22, actualizado_em=now()
         WHERE id=$1`,
        [req.params.id, d.nome, d.descricao, d.classificacao, d.natureza, d.provincia, d.municipio, d.comuna, d.abrangencia, d.estado, d.custo,
         d.moeda, d.data_inicio, d.data_fim, d.extensao_km, d.empreiteiro, d.fiscalizacao, d.relatorio_url, d.lon, d.lat, lineWkt(d.tracado), req.user.id]
    ).catch((e) => (e.code === "22P02" ? { rowCount: 0 } : Promise.reject(e)));
    if (!rowCount) return res.status(404).json({ erro: "Projecto não encontrado." });
    await audit(req, "editar", "projecto", req.params.id, { nome: d.nome });
    const out = await q(`${SELECT} WHERE p.id = $1`, [req.params.id]);
    res.json(out.rows[0]);
});

r.delete("/:id", exigirPapel("admin", "editor"), async (req, res) => {
    const { rows } = await q("SELECT nome, origem FROM projectos WHERE id = $1", [req.params.id]).catch((e) =>
        e.code === "22P02" ? { rows: [] } : Promise.reject(e)
    );
    if (!rows[0]) return res.status(404).json({ erro: "Projecto não encontrado." });
    if (rows[0].origem === "arcgis" && req.user.papel !== "admin")
        return res.status(403).json({ erro: "Só o administrador pode eliminar projectos importados do SIGPIP/ArcGIS." });
    await q("DELETE FROM projectos WHERE id = $1", [req.params.id]);
    await audit(req, "eliminar", "projecto", req.params.id, { nome: rows[0].nome });
    res.json({ ok: true });
});

export default r;
