import { useEffect, useRef, useState } from "react";
import { TriangleAlert, CheckCircle2, ChevronLeft, ChevronRight } from "lucide-react";
import FeatureLayer from "@arcgis/core/layers/FeatureLayer";
import { FS, ROAD_CLASSES } from "../config";
import { useMapView } from "../useMapView";
import { MapControls } from "../MapControls";
import { classRenderer } from "../roadLayers";
import { fmtNumber } from "../lib";

/** Camadas com campos de fiscalização (Comp_Med, Comp_Rep, Diferenca, Alerta). */
const ALERT_LAYERS = [
    { id: "classes", title: "Classes Cacuaco", url: `${FS}/ClassesCacuaco_07042015/FeatureServer/0` },
    { id: "cacuaco", title: "Estrada Nacional de Cacuaco", url: `${FS}/Estrada_Nacional_de_Cacuaco/FeatureServer/0` },
];

const popupTemplate = {
    title: "Detecção Satelite: {Class_name}",
    outFields: ["*"],
    expressionInfos: [
        {
            name: "alerta",
            expression: "IIf($feature.Alerta == 1, '1  ⚠ Discrepância entre o comprimento medido e o reportado', Text($feature.Alerta))",
        },
    ],
    fieldInfos: [
        { fieldName: "Shape__Area", format: { places: 2, digitSeparator: true } },
        { fieldName: "Data", format: { dateFormat: "short-date-short-time" } },
    ],
    content: [
        {
            type: "text",
            text: `<div style="text-align:center;font-weight:600;margin-bottom:6px">Monitoramento por Satélite</div>
<b>Camada construida:</b> {Class_name}<br/>
<b>Comprimento Médido (m):</b> {Comp_Med}<br/>
<b>Comprimento Reportado (m):</b> {Comp_Rep}<br/>
<b>Diferença (m):</b> {Diferenca}<br/>
<b>Área:</b> {Shape__Area}<br/>
<b>Data:</b> {Data}<br/>
<b>Alerta</b>: {expression/alerta}`,
        },
        {
            type: "media",
            mediaInfos: [{ type: "image", caption: "Relatório de fiscalização", value: { sourceURL: "{Rel_Fiscal}", linkURL: "{Rel_Fiscal}" } }],
        },
    ],
} as unknown as __esri.PopupTemplateProperties;

interface AlertRow {
    layer: string;
    oid: number;
    classe: string;
    med: number;
    rep: number;
    dif: number;
    alerta: number;
    graphic: __esri.Graphic;
}

export default function Alertas() {
    const { ref, view } = useMapView({ popupDock: true });
    const [rows, setRows] = useState<AlertRow[]>([]);
    const [open, setOpen] = useState(true);
    const [soAlertas, setSoAlertas] = useState(false);
    const [erro, setErro] = useState(false);
    const layers = useRef<Record<string, FeatureLayer>>({});

    useEffect(() => {
        if (!view) return;
        const fls = ALERT_LAYERS.map(
            (l) =>
                new FeatureLayer({
                    url: l.url,
                    title: l.title,
                    outFields: ["*"],
                    refreshInterval: 2,
                    renderer: classRenderer() as unknown as __esri.Renderer,
                    popupTemplate,
                })
        );
        // Contorno vermelho nas feições em alerta
        const alertOutline = fls.map(
            (_l, i) =>
                new FeatureLayer({
                    url: ALERT_LAYERS[i].url,
                    definitionExpression: "Alerta = 1",
                    refreshInterval: 2,
                    popupEnabled: false,
                    listMode: "hide",
                    renderer: {
                        type: "simple",
                        symbol: { type: "simple-fill", color: [0, 0, 0, 0], outline: { color: [255, 40, 40, 1], width: 2.5 } },
                    } as unknown as __esri.SimpleRenderer,
                })
        );
        view.map!.addMany([...fls, ...alertOutline]);
        fls.forEach((l, i) => (layers.current[ALERT_LAYERS[i].id] = l));

        Promise.all(
            fls.map((l, i) =>
                l.queryFeatures({ where: "1=1", outFields: ["*"], returnGeometry: true }).then((r) =>
                    r.features.map((g) => ({
                        layer: ALERT_LAYERS[i].title,
                        oid: g.attributes.FID,
                        classe: g.attributes.Class_name,
                        med: g.attributes.Comp_Med,
                        rep: g.attributes.Comp_Rep,
                        dif: g.attributes.Diferenca,
                        alerta: g.attributes.Alerta,
                        graphic: g,
                    }))
                )
            )
        ).then((all) => setRows(all.flat()))
            .catch(() => setErro(true));

        fls[0].when(() => fls[0].queryExtent()).then((r) => r.extent && view.goTo(r.extent.clone().expand(2.2)))
            .catch(() => undefined);
    }, [view]);

    const visiveis = rows.filter((r) => !soAlertas || r.alerta === 1);
    const nAlertas = rows.filter((r) => r.alerta === 1).length;

    return (
        <div className="absolute inset-0">
            <div ref={ref} className="absolute inset-0" />
            <MapControls view={view} home={null} className="top-5 left-5" />

            {/* Lista de detecções */}
            <div
                className={`sig-glass sig-in absolute top-5 left-[80px] z-10 overflow-hidden transition-all ${open ? "w-[360px]" : "w-[52px]"} max-h-[calc(100%-330px)] flex flex-col`}
            >
                <div className="sig-glass-head flex items-center justify-between px-3.5 py-3">
                    {open && (
                        <span className="flex items-center gap-2.5">
                            <span className="w-8 h-8 rounded-lg bg-red-500/20 flex items-center justify-center">
                                <TriangleAlert className="w-4 h-4 text-red-300" />
                            </span>
                            <span>
                                <span className="block text-[15px] font-bold leading-tight">Detecções</span>
                                <span className="block text-[11px] text-white/60 leading-tight">
                                    <b className="text-red-300">{nAlertas}</b> em alerta · {rows.length} no total
                                </span>
                            </span>
                        </span>
                    )}
                    <button onClick={() => setOpen((o) => !o)} aria-label="Recolher">
                        {open ? <ChevronLeft className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />}
                    </button>
                </div>
                {open && (
                    <>
                        <label className="flex items-center gap-2 px-3.5 py-2.5 text-[13px] text-white/80 border-b border-white/5 cursor-pointer accent-[#e08a4f]">
                            <input type="checkbox" checked={soAlertas} onChange={(e) => setSoAlertas(e.target.checked)} /> Mostrar só alertas
                        </label>
                        <div className="overflow-y-auto sig-scroll">
                            {visiveis.map((r) => (
                                <button
                                    key={`${r.layer}-${r.oid}`}
                                    onClick={() => {
                                        view?.goTo(r.graphic.geometry!.extent!.clone().expand(1.5));
                                        view?.openPopup({ features: [r.graphic] });
                                    }}
                                    className={`w-full text-left px-3.5 py-3 border-b border-white/5 hover:bg-white/5 flex gap-3 transition-colors ${r.alerta === 1 ? "bg-red-500/[0.07]" : ""}`}
                                >
                                    {r.alerta === 1 ? (
                                        <TriangleAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                                    ) : (
                                        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                                    )}
                                    <span className="text-[13px] leading-relaxed">
                                        <span className="font-semibold">{r.classe}</span> <span className="text-white/50">· {r.layer}</span>
                                        <br />
                                        <span className="text-white/70">
                                            Medido {fmtNumber(r.med)} m · Reportado {fmtNumber(r.rep)} m ·{" "}
                                            <span className={r.alerta === 1 ? "text-red-300 font-semibold" : ""}>Dif. {fmtNumber(r.dif)} m</span>
                                        </span>
                                    </span>
                                </button>
                            ))}
                            {!rows.length && <div className="px-3 py-4 text-sm text-white/60">{erro ? "Falha ao carregar as detecções (rede)." : "A carregar detecções…"}</div>}
                        </div>
                    </>
                )}
            </div>

            {/* Legenda */}
            <div className="sig-glass absolute left-5 bottom-8 z-10 px-4 py-3.5 min-w-[200px]">
                <div className="sig-eyebrow mb-0.5">Legenda</div>
                <div className="text-[15px] font-bold mb-2">Classes Cacuaco</div>
                {ROAD_CLASSES.map((c) => (
                    <div key={c.label} className="flex items-center gap-2.5 py-1 text-[13px] text-white/85">
                        <span className="w-5 h-3.5 rounded-[4px] ring-1 ring-white/25" style={{ background: c.color }} />
                        {c.label}
                    </div>
                ))}
                <div className="flex items-center gap-2.5 py-1 text-[13px] text-white/85 border-t border-white/10 mt-1.5 pt-2">
                    <span className="w-5 h-3.5 rounded-[4px] ring-2 ring-red-500" /> Em alerta
                </div>
            </div>
        </div>
    );
}
