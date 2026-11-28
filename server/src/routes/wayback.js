// Esri World Imagery Wayback: lista de versões e data real de captura num ponto.
// O servidor faz as consultas à Esri e guarda a resposta em cache. Com rede lenta, o browser fazia
// ~60 pedidos (6 camadas de metadados × ~10 versões), presos ao limite de 6 ligações por servidor.
// Os dados continuam a vir ao vivo da Esri; só passam por aqui.
import { Router } from "express";
import { exigirLogin } from "../auth.js";

const CONFIG_URL = "https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json";
const CONFIG_TTL = 6 * 3600 * 1000; // novas versões saem ~1 vez por mês
const CAPTURA_TTL = 7 * 24 * 3600 * 1000; // a data de captura de uma versão publicada não muda
const CAPTURA_MAX = 5000;

const r = Router();
r.use(exigirLogin);

let config = null; // { em, releases: [{num,date,url,metadataUrl}] }
let configPendente = null;

async function obterConfig() {
    if (config && Date.now() - config.em < CONFIG_TTL) return config.releases;
    if (!configPendente) {
        configPendente = fetch(CONFIG_URL, { signal: AbortSignal.timeout(60000) })
            .then((x) => {
                if (!x.ok) throw new Error(`Wayback config HTTP ${x.status}`);
                return x.json();
            })
            .then((cfg) => {
                const releases = Object.entries(cfg)
                    .map(([num, v]) => ({
                        num: Number(num),
                        date: (String(v.itemTitle).match(/\d{4}-\d{2}-\d{2}/) || [""])[0],
                        url: v.itemURL,
                        metadataUrl: v.metadataLayerUrl,
                    }))
                    .filter((x) => x.date && /^https:\/\/[a-z0-9.-]+\.arcgis\.com\//.test(x.metadataUrl ?? ""))
                    .sort((a, b) => b.date.localeCompare(a.date));
                config = { em: Date.now(), releases };
                return releases;
            })
            .finally(() => {
                configPendente = null;
            });
    }
    try {
        return await configPendente;
    } catch (e) {
        if (config) return config.releases; // rede falhou: usa a última lista conhecida
        throw e;
    }
}

const capturas = new Map(); // chave -> { em, valor } | { pendente }

// No máximo 8 pedidos à Esri em simultâneo; o limite de tempo só conta depois de o pedido começar
// (com dezenas em paralelo e rede lenta, os pedidos em fila esgotavam o tempo sem chegar a sair).
const MAX_PARALELO = 8;
let activos = 0;
const fila = [];
async function pedirEsri(url) {
    if (activos >= MAX_PARALELO) await new Promise((ok) => fila.push(ok));
    activos++;
    try {
        const x = await fetch(url, { signal: AbortSignal.timeout(30000) });
        return await x.json();
    } finally {
        activos--;
        fila.shift()?.();
    }
}

async function consultarCaptura(rel, lon, lat) {
    const qs = new URLSearchParams({
        geometry: `${lon},${lat}`,
        geometryType: "esriGeometryPoint",
        inSR: "4326",
        spatialRel: "esriSpatialRelIntersects",
        outFields: "SRC_DATE2,NICE_DESC,SRC_RES",
        returnGeometry: "false",
        f: "json",
    });
    // camadas 3..8 = 30 cm .. 4,8 m; usa-se a mais detalhada com imagem no ponto
    const res = await Promise.all(
        [3, 4, 5, 6, 7, 8].map((layer) =>
            pedirEsri(`${rel.metadataUrl}/${layer}/query?${qs}`)
                .then((j) => (j?.error ? undefined : (j?.features?.[0]?.attributes ?? null)))
                .catch(() => undefined)
        )
    );
    const a = res.find((x) => x?.SRC_DATE2);
    if (!a) {
        if (res.every((x) => x === undefined)) throw new Error("Wayback sem resposta");
        return null;
    }
    return { date: new Date(a.SRC_DATE2).toISOString().slice(0, 10), source: a.NICE_DESC || "Esri", resolution: a.SRC_RES ?? null };
}

r.get("/wayback/versoes", async (_req, res) => {
    try {
        const releases = await obterConfig();
        res.set("Cache-Control", "private, max-age=3600").json(releases);
    } catch {
        res.status(502).json({ erro: "O serviço Esri Wayback não respondeu." });
    }
});

r.get("/wayback/captura", async (req, res) => {
    const num = Number(req.query.num);
    const lon = Number(req.query.lon);
    const lat = Number(req.query.lat);
    if (!Number.isInteger(num) || !isFinite(lon) || !isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90)
        return res.status(400).json({ erro: "Parâmetros inválidos." });
    const chave = `${num}:${lon.toFixed(3)}:${lat.toFixed(3)}`;
    const c = capturas.get(chave);
    if (c?.valor !== undefined && Date.now() - c.em < CAPTURA_TTL) return res.json(c.valor);
    try {
        let pendente = c?.pendente;
        if (!pendente) {
            const rel = (await obterConfig()).find((x) => x.num === num);
            if (!rel) return res.status(404).json({ erro: "Versão Wayback inexistente." });
            pendente = consultarCaptura(rel, Number(lon.toFixed(3)), Number(lat.toFixed(3)));
            capturas.set(chave, { pendente });
        }
        const valor = await pendente;
        if (capturas.size >= CAPTURA_MAX) capturas.delete(capturas.keys().next().value);
        capturas.set(chave, { em: Date.now(), valor });
        res.json(valor);
    } catch {
        capturas.delete(chave); // falha de rede: não guardar, tentar de novo na próxima vez
        res.status(502).json({ erro: "O serviço Esri Wayback não respondeu." });
    }
});

export default r;
