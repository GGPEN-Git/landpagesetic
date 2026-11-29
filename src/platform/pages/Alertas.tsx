import { useEffect, useMemo, useRef, useState } from "react";
import { TriangleAlert, CheckCircle2, FileText } from "lucide-react";
import FeatureLayer from "@arcgis/core/layers/FeatureLayer";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer";
import Graphic from "@arcgis/core/Graphic";
import { FS, ROAD_CLASSES } from "../config";
import { useMapView } from "../useMapView";
import { MapControls } from "../MapControls";
import { classRenderer } from "../roadLayers";
import { fmtNumber } from "../lib";

/** Camadas com campos de fiscalização (Comp_Med, Comp_Rep, Diferenca, Alerta, Data, Rel_Fiscal). */
const ALERT_LAYERS = [
    {
        id: "classes",
        title: "Classes Cacuaco",
        url: `${FS}/ClassesCacuaco_07042015/FeatureServer/0`,
    },
    {
        id: "cacuaco",
        title: "Estrada Nacional de Cacuaco",
        url: `${FS}/Estrada_Nacional_de_Cacuaco/FeatureServer/0`,
    },
];

interface AlertRow {
    chave: string;
    layer: string;
    oid: number;
    classe: string;
    med: number;
    rep: number;
    dif: number;
    alerta: number;
    data: number | null; // epoch ms
    area: number | null;
    relatorio: string | null;
    graphic: __esri.Graphic;
}

// As datas do serviço são dias (00:00 UTC): formatar em UTC para não mudar de dia
const fmtDia = (ms: number | null) => (ms ? new Date(ms).toLocaleDateString("pt-PT", { timeZone: "UTC" }) : "");
const chaveMes = (ms: number) => new Date(ms).toISOString().slice(0, 7); // "2015-04"
const nomeMes = (k: string) => {
    const s = new Date(`${k}-01T00:00:00Z`).toLocaleDateString("pt-PT", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
    });
    return s.charAt(0).toUpperCase() + s.slice(1);
};
/** Expressão SQL para um mês (campo Data), ou "" para todos. */
function filtroMes(k: string) {
    if (!k) return "";
    const [y, m] = k.split("-").map(Number);
    const fim = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
    return `Data >= TIMESTAMP '${k}-01 00:00:00' AND Data < TIMESTAMP '${fim}-01 00:00:00'`;
}

export default function Alertas() {
    const { ref, view } = useMapView();
    const [rows, setRows] = useState<AlertRow[]>([]);
    const [soAlertas, setSoAlertas] = useState(false);
    const [mes, setMes] = useState("");
    const [aberta, setAberta] = useState<string | null>(null);
    const [erro, setErro] = useState(false);
    const camadas = useRef<FeatureLayer[]>([]);
    const contornos = useRef<FeatureLayer[]>([]);
    const realce = useRef<GraphicsLayer | null>(null);
    const listaRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!view) return;
        view.popupEnabled = false; // os detalhes aparecem no painel Detecções
        const fls = ALERT_LAYERS.map(
            (l) =>
                new FeatureLayer({
                    url: l.url,
                    title: l.title,
                    outFields: ["*"],
                    refreshInterval: 2,
                    popupEnabled: false,
                    renderer: classRenderer() as unknown as __esri.Renderer,
                }),
        );
        // Contorno vermelho nas feições em alerta
        const alertOutline = ALERT_LAYERS.map(
            (l) =>
                new FeatureLayer({
                    url: l.url,
                    definitionExpression: "Alerta = 1",
                    refreshInterval: 2,
                    popupEnabled: false,
                    listMode: "hide",
                    renderer: {
                        type: "simple",
                        symbol: {
                            type: "simple-fill",
                            color: [0, 0, 0, 0],
                            outline: { color: [255, 40, 40, 1], width: 2.5 },
                        },
                    } as unknown as __esri.SimpleRenderer,
                }),
        );
        const gl = new GraphicsLayer({ listMode: "hide" });
        view.map!.addMany([...fls, ...alertOutline, gl]);
        camadas.current = fls;
        contornos.current = alertOutline;
        realce.current = gl;

        Promise.all(
            fls.map((l, i) =>
                l
                    .queryFeatures({
                        where: "1=1",
                        outFields: ["*"],
                        returnGeometry: true,
                    })
                    .then((r) =>
                        r.features.map((g) => {
                            const a = g.attributes;
                            return {
                                chave: `${ALERT_LAYERS[i].id}-${a.FID}`,
                                layer: ALERT_LAYERS[i].title,
                                oid: a.FID,
                                classe: a.Class_name,
                                med: a.Comp_Med,
                                rep: a.Comp_Rep,
                                dif: a.Diferenca,
                                alerta: a.Alerta,
                                data: typeof a.Data === "number" ? a.Data : null,
                                area: a.Shape__Area ?? null,
                                relatorio: typeof a.Rel_Fiscal === "string" && /^https?:\/\//.test(a.Rel_Fiscal) ? a.Rel_Fiscal : null,
                                graphic: g,
                            } as AlertRow;
                        }),
                    ),
            ),
        )
            .then((all) => setRows(all.flat().sort((x, y) => y.alerta - x.alerta || (y.data ?? 0) - (x.data ?? 0))))
            .catch(() => setErro(true));

        fls[0]
            .when(() => fls[0].queryExtent())
            .then((r) => r.extent && view.goTo(r.extent.clone().expand(2.2)))
            .catch(() => undefined);

        // Clique numa zona do mapa abre a detecção correspondente na lista
        const h = view.on("click", async (e: { x: number; y: number }) => {
            const r = await view.hitTest(e, { include: fls });
            const hit = r.results.find((x) => x.type === "graphic") as { graphic: __esri.Graphic } | undefined;
            if (!hit) return setAberta(null);
            const i = fls.indexOf(hit.graphic.layer as FeatureLayer);
            if (i >= 0) setAberta(`${ALERT_LAYERS[i].id}-${hit.graphic.attributes.FID}`);
        });
        return () => h.remove();
    }, [view]);

    // Filtro por mês também no mapa
    useEffect(() => {
        const f = filtroMes(mes);
        camadas.current.forEach((l) => (l.definitionExpression = f));
        contornos.current.forEach((l) => (l.definitionExpression = f ? `Alerta = 1 AND ${f}` : "Alerta = 1"));
    }, [mes]);

    const meses = useMemo(() => [...new Set(rows.filter((r) => r.data).map((r) => chaveMes(r.data!)))].sort().reverse(), [rows]);
    const doMes = rows.filter((r) => !mes || (r.data && chaveMes(r.data) === mes));
    const visiveis = doMes.filter((r) => !soAlertas || r.alerta === 1);
    const nAlertas = doMes.filter((r) => r.alerta === 1).length;
    const sel = rows.find((r) => r.chave === aberta) ?? null;

    // Realça a detecção aberta, aproxima o mapa e mostra-a na lista
    useEffect(() => {
        const gl = realce.current;
        gl?.removeAll();
        if (!sel || !view || !gl) return;
        gl.add(
            new Graphic({
                geometry: sel.graphic.geometry!,
                symbol: {
                    type: "simple-fill",
                    color: [224, 138, 79, 0.18],
                    outline: { color: [240, 168, 115, 1], width: 3 },
                } as __esri.SimpleFillSymbolProperties,
            }),
        );
        const ext = sel.graphic.geometry?.extent;
        if (ext) view.goTo(ext.clone().expand(1.6), { duration: 900 }).catch(() => undefined);
        listaRef.current?.querySelector(`[data-chave="${sel.chave}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, [sel, view]);

    return (
        <div className="sig-pagina-doca absolute inset-0 flex">
            {/* Detecções: painel encostado à esquerda, sempre visível */}
            <aside className="sig-doca sig-detecoes sig-in">
                <div className="px-5 pt-5 pb-3">
                    <div className="sig-eyebrow">Alertas</div>
                    <div className="flex items-baseline gap-2 mt-1">
                        <h2 className="text-[19px] font-bold">Detecções</h2>
                        <span className="ml-auto text-[11px] text-white/60 tabular-nums">
                            <b className="text-red-300">{nAlertas}</b> em alerta · {doMes.length}
                        </span>
                    </div>
                </div>
                <div className="flex items-center gap-2 px-3 py-2.5 border-b border-white/5">
                    <select className="sig-select !h-[34px] !text-[13px] flex-1 min-w-0" value={mes} onChange={(e) => (setMes(e.target.value), setAberta(null))} aria-label="Mês da análise">
                        <option value="">Todos os meses</option>
                        {meses.map((k) => (
                            <option key={k} value={k}>
                                {nomeMes(k)}
                            </option>
                        ))}
                    </select>
                    <button
                        onClick={() => setSoAlertas((s) => !s)}
                        className={`shrink-0 h-[34px] px-3 rounded-[10px] text-[12px] font-semibold border transition-colors ${
                            soAlertas ? "bg-red-500/20 border-red-400/40 text-red-200" : "bg-white/5 border-white/10 text-white/70 hover:bg-white/10"
                        }`}
                        aria-pressed={soAlertas}
                    >
                        Só alertas
                    </button>
                </div>
                <div ref={listaRef} className="flex-1 min-h-0 overflow-y-auto sig-scroll">
                    {visiveis.map((r) => {
                        const on = r.chave === aberta;
                        return (
                            <div key={r.chave} data-chave={r.chave} className={`border-b border-white/5 ${on ? "bg-white/[0.07]" : r.alerta === 1 ? "bg-red-500/[0.07]" : ""}`}>
                                <button onClick={() => setAberta(on ? null : r.chave)} className="w-full text-left px-4 py-3 hover:bg-white/5 flex gap-3 transition-colors" aria-expanded={on}>
                                    {r.alerta === 1 ? <TriangleAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" /> : <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />}
                                    <span className="text-[13px] leading-relaxed min-w-0">
                                        <span className="font-semibold">{r.classe}</span> <span className="text-white/50">· {r.layer}</span>
                                        {r.data && <span className="text-white/50"> · {fmtDia(r.data)}</span>}
                                        <br />
                                        <span className="text-white/70">
                                            Medido {fmtNumber(r.med)} m · Reportado {fmtNumber(r.rep)} m ·{" "}
                                            <span className={r.alerta === 1 ? "text-red-300 font-semibold" : ""}>Dif. {fmtNumber(r.dif)} m</span>
                                        </span>
                                    </span>
                                </button>
                                {on && (
                                    <div className="sig-in px-4 pb-3 pl-12 text-[12.5px] text-white/75 space-y-2">
                                        {r.alerta === 1 && <p className="text-red-200">Discrepância entre o comprimento medido por satélite e o reportado pelo empreiteiro.</p>}
                                        <div className="grid grid-cols-2 gap-2">
                                            <div className="rounded-lg bg-white/5 px-2.5 py-1.5">
                                                <div className="text-[10px] uppercase tracking-wider text-white/45">Data da análise</div>
                                                <div className="font-semibold">{fmtDia(r.data) || "—"}</div>
                                            </div>
                                            <div className="rounded-lg bg-white/5 px-2.5 py-1.5">
                                                <div className="text-[10px] uppercase tracking-wider text-white/45">Área</div>
                                                <div className="font-semibold">{r.area ? `${fmtNumber(Math.round(r.area))} m²` : "—"}</div>
                                            </div>
                                        </div>
                                        {r.relatorio && (
                                            <a href={r.relatorio} target="_blank" rel="noopener noreferrer" className="sig-btn sig-btn-primary !rounded-full px-3.5 py-1.5 text-[12.5px]">
                                                <FileText className="w-3.5 h-3.5" /> Relatório de fiscalização
                                            </a>
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                    {!rows.length && <div className="px-4 py-4 text-sm text-white/60">{erro ? "Falha ao carregar as detecções (rede)." : "A carregar detecções…"}</div>}
                    {rows.length > 0 && !visiveis.length && <div className="px-4 py-4 text-sm text-white/60">Nenhuma detecção neste filtro.</div>}
                </div>
            </aside>

            <div className="relative flex-1 min-w-0 min-h-0">
                <div ref={ref} className="absolute inset-0" />
                <MapControls view={view} home={null} className="top-5 left-5" />

                {/* Legenda (como na Visão Geral) */}
                <div className="sig-glass sig-legenda w-max max-w-[calc(100%-40px)] absolute left-1/2 -translate-x-1/2 bottom-8 z-10 flex flex-wrap items-center justify-center gap-1 p-1.5">
                    {ROAD_CLASSES.map((c) => (
                        <span key={c.label} className="sig-chip">
                            <span className="w-3.5 h-3 rounded-[3px] ring-1 ring-white/30" style={{ background: c.color }} />
                            <span className="uppercase">{c.label}</span>
                        </span>
                    ))}
                    <span className="sig-chip">
                        <span className="w-3.5 h-3 rounded-[3px] ring-2 ring-red-500" />
                        <span className="uppercase">Em alerta</span>
                    </span>
                </div>
            </div>
        </div>
    );
}
