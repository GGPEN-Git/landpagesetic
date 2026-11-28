import { api } from "./api";

export function download(filename: string, content: string, type = "application/json") {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ------------------------------------------------------------------ */
/* Formatação                                                          */
/* ------------------------------------------------------------------ */

export const clean = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

export function fmtDateISO(iso: string) {
    const [y, m, d] = iso.split("-");
    return `${d}/${m}/${y}`;
}

export function fmtDate(v: unknown): string {
    if (v === null || v === undefined || v === "") return "";
    if (typeof v === "number") return new Date(v).toLocaleDateString("pt-PT");
    return clean(v);
}

export function fmtNumber(v: unknown, digits = 2): string {
    const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
    if (!isFinite(n)) return clean(v);
    return n.toLocaleString("pt-PT", { minimumFractionDigits: 0, maximumFractionDigits: digits });
}

export function fmtMoney(v: unknown, currency = "AOA") {
    const n = typeof v === "number" ? v : Number(v);
    if (!isFinite(n) || n === 0) return "";
    return `${n.toLocaleString("pt-PT", { maximumFractionDigits: 0 })} ${currency}`;
}

/** Comparação tolerante de nomes (acentos, hífens, espaços). */
export const norm = (s: unknown) =>
    clean(s)
        .toLowerCase()
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/[^a-z0-9]/g, "");

/* ------------------------------------------------------------------ */
/* Esri World Imagery Wayback                                          */
/* ------------------------------------------------------------------ */

export interface WaybackRelease {
    num: number;
    /** Data da versão (publicação), ISO. */
    date: string;
    url: string;
    metadataUrl: string;
}

let waybackCache: Promise<WaybackRelease[]> | null = null;

// A API do SIGPIP consulta a Esri e guarda as respostas em cache (ver server/src/routes/wayback.js).
export function getWaybackReleases(): Promise<WaybackRelease[]> {
    if (!waybackCache) {
        waybackCache = api<WaybackRelease[]>("/wayback/versoes").catch((e) => {
            waybackCache = null;
            throw e;
        });
    }
    return waybackCache;
}

export interface CaptureInfo {
    date: string; // ISO
    source: string;
    resolution: number | null;
}

const captureCache = new Map<string, Promise<CaptureInfo | null>>();

/** Data real de captura da imagem Wayback num ponto. */
export function getWaybackCapture(rel: WaybackRelease, lon: number, lat: number): Promise<CaptureInfo | null> {
    const key = `${rel.num}:${lon.toFixed(3)}:${lat.toFixed(3)}`;
    if (!captureCache.has(key)) {
        captureCache.set(
            key,
            api<CaptureInfo | null>(`/wayback/captura?num=${rel.num}&lon=${lon.toFixed(3)}&lat=${lat.toFixed(3)}`).catch(() => {
                captureCache.delete(key); // falha de rede: tentar de novo na próxima vez
                return null;
            })
        );
    }
    return captureCache.get(key)!;
}
