import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ChevronsUp, ChevronsDown, X, Layers, Ruler, ArrowLeftRight, Crosshair, CalendarDays, Info, FileText } from "lucide-react";
import Swipe from "@arcgis/core/widgets/Swipe";
import type ImageryTileLayer from "@arcgis/core/layers/ImageryTileLayer";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer";
import Graphic from "@arcgis/core/Graphic";
import DistanceMeasurement2D from "@arcgis/core/widgets/DistanceMeasurement2D";
import * as reactiveUtils from "@arcgis/core/core/reactiveUtils";
import type FeatureLayer from "@arcgis/core/layers/FeatureLayer";
import { ATTR_LABELS, ImageSource, ROAD_CLASSES, RoadProject, STATUS, normalizeStatus } from "../config";
import { getEstradas, getImagens } from "../api";
import { useMapView } from "../useMapView";
import { MapControls } from "../MapControls";
import { clean, fmtDate, fmtDateISO, fmtMoney, fmtNumber, getWaybackCapture, getWaybackReleases, WaybackRelease } from "../lib";
import { ImageOption, ajustarMascara, createRoadLayer, imageOptionsForProject, layerFor } from "../roadLayers";

type Row = { label: string; value: string; link?: boolean };

function buildRows(a: Record<string, unknown>, extra: Record<string, string> = {}): Row[] {
    const rows: Row[] = [];
    for (const [label, fields] of ATTR_LABELS) {
        const f = fields.find((k) => clean(a[k]) !== "");
        let value = f ? a[f] : "";
        if (!f) {
            const ex = extra[label] ?? extra[fields[0]] ?? (label === "Província" ? extra.Provincia : label === "Município" ? extra.Municipio : undefined);
            if (ex) rows.push({ label, value: ex });
            continue;
        }
        if (label === "Estado da Obra") value = STATUS[normalizeStatus(value)].label;
        else if (label.startsWith("Custo")) value = fmtMoney(value as number);
        else if (label.startsWith("Data")) value = fmtDate(value);
        else if (label === "Comprimento") {
            const unit = /km/i.test(f) ? " km" : " m";
            value = fmtNumber(value) + unit;
        }
        const v = clean(value);
        if (v) rows.push({ label, value: v, link: label === "Relatório" && /^https?:/.test(v) });
    }
    if (extra.Comprimento && !rows.some((r) => r.label === "Comprimento")) rows.push({ label: "Comprimento", value: extra.Comprimento });
    return rows;
}

export default function Analise() {
    const { ref, view } = useMapView();
    const [PROJECTS, setProjects] = useState<RoadProject[]>([]);
    const [IMAGES, setImages] = useState<ImageSource[]>([]);
    const [catErro, setCatErro] = useState("");
    const [sel, setSel] = useState<RoadProject | null>(null);

    // Estradas e imagens vêm da base de dados
    useEffect(() => {
        Promise.all([getEstradas(), getImagens()])
            .then(([es, ims]) => {
                const ps = es.map((e) => ({ id: e.id, name: e.nome, layers: e.camadas, images: e.imagens, extra: e.extra }));
                setImages(ims);
                setProjects(ps);
                setSel((s) => s ?? ps[0] ?? null);
            })
            .catch((e) => setCatErro(e.message));
    }, []);
    const [listOpen, setListOpen] = useState(true);
    const [rows, setRows] = useState<Row[]>([]);
    const [classes, setClasses] = useState<string[]>([]);
    const [center, setCenter] = useState<{ lon: number; lat: number } | null>(null);
    const [projExtent, setProjExtent] = useState<__esri.Extent | null>(null);
    const [panel, setPanel] = useState(true);
    // em ecrãs baixos o painel Análise começa minimizado, para não tapar o mapa
    const [panelMin, setPanelMin] = useState(() => window.innerHeight < 800);
    const [swipeOn, setSwipeOn] = useState(true);
    const [options, setOptions] = useState<ImageOption[]>([]);
    const [allWb, setAllWb] = useState<WaybackRelease[]>([]);
    const [antes, setAntes] = useState("");
    const [depois, setDepois] = useState("");
    const [pos, setPos] = useState(50);
    const [showVector, setShowVector] = useState(true);
    const [loadingDates, setLoadingDates] = useState(false);
    const [measure, setMeasure] = useState(false);
    const [coords, setCoords] = useState("");
    const roadLayers = useRef<FeatureLayer[]>([]);
    const imageLayers = useRef<__esri.Layer[]>([]);
    const swipeRef = useRef<Swipe | null>(null);
    const footprints = useRef<GraphicsLayer | null>(null);
    const measureRef = useRef<DistanceMeasurement2D | null>(null);

    // Coordenadas do cursor
    useEffect(() => {
        if (!view) return;
        const h = view.on("pointer-move", (e: { x: number; y: number }) => {
            const p = view.toMap({ x: e.x, y: e.y });
            if (p?.longitude != null) setCoords(`${p.longitude.toFixed(3).replace(".", ",")} ${p.latitude!.toFixed(3).replace(".", ",")} Graus`);
        });
        view.ui.padding = { top: 15, right: 70, bottom: 15, left: 15 };
        return () => h.remove();
    }, [view]);

    // Selecção de projecto: camadas vectoriais, atributos, extensão
    useEffect(() => {
        if (!view || !sel) return;
        let cancel = false;
        view.map!.removeMany(roadLayers.current);
        roadLayers.current = [];
        setRows([]);
        setClasses([]);
        setCenter(null);
        setProjExtent(null);
        (async () => {
            try {
                const layers = await Promise.all(sel.layers.map((u, i) => createRoadLayer(u, i === 0 ? sel.name : `${sel.name} (${i + 1})`)));
                if (cancel) return;
                // a camada de atributos (1.ª) fica por cima
                layers.slice().reverse().forEach((l) => view.map!.add(l));
                layers.forEach((l) => (l.visible = showVector));
                roadLayers.current = layers;
                const [first] = await layers[0].queryFeatures({ where: "1=1", outFields: ["*"], returnGeometry: false, num: 1 }).then((r) => r.features);
                if (!cancel) setRows(buildRows(first?.attributes ?? {}, sel.extra));
                const cls = new Set<string>();
                for (const l of layers) {
                    if (!l.fields.some((f) => f.name === "Class_name")) continue;
                    const r = await l.queryFeatures({ where: "1=1", outFields: ["Class_name"], returnDistinctValues: true, returnGeometry: false });
                    r.features.forEach((f) => clean(f.attributes.Class_name) && cls.add(clean(f.attributes.Class_name)));
                }
                if (!cancel) setClasses([...cls]);
                const exts = await Promise.all(layers.map((l) => l.queryExtent({ where: "1=1", outSpatialReference: { wkid: 4326 } })));
                let ext = exts[0].extent;
                exts.slice(1).forEach((e) => e.extent && (ext = ext ? ext.union(e.extent) : e.extent));
                if (cancel || !ext) return;
                setProjExtent(ext.clone().expand(1.25));
                setCenter({ lon: ext.center.longitude!, lat: ext.center.latitude! });
                // com imagens GGPEN, o enquadramento é feito sobre a área das imagens (efeito abaixo)
                if (!sel.images?.length) view.goTo(ext.clone().expand(1.25)).catch(() => undefined);
            } catch {
                if (!cancel) setRows([{ label: "Aviso", value: "Não foi possível carregar a camada deste projecto." }]);
            }
        })();
        return () => {
            cancel = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view, sel]);

    useEffect(() => roadLayers.current.forEach((l) => (l.visible = showVector)), [showVector]);

    // Datas disponíveis (imagens do projecto + versões distintas do Esri Wayback neste local)
    useEffect(() => {
        if (!sel || !center) return;
        let cancel = false;
        const proj = imageOptionsForProject(IMAGES, sel.images);
        setOptions(proj);
        if (proj.length >= 2) {
            setAntes(proj[0].key);
            setDepois(proj[proj.length - 1].key);
        } else {
            // com 1 imagem GGPEN, mostra-a já (o "antes" vem do Wayback quando a pesquisa terminar)
            setAntes("");
            setDepois(proj.length === 1 ? proj[0].key : "");
        }
        setLoadingDates(true);
        (async () => {
            try {
                const rels = await getWaybackReleases();
                if (cancel) return;
                setAllWb(rels);
                // uma versão por ano (a mais recente de cada ano) + as 4 mais recentes
                const byYear = new Map<string, WaybackRelease>();
                rels.forEach((r) => !byYear.has(r.date.slice(0, 4)) && byYear.set(r.date.slice(0, 4), r));
                const sample = [...new Set([...rels.slice(0, 4), ...byYear.values()])];
                const caps = await Promise.all(sample.map((r) => getWaybackCapture(r, center.lon, center.lat).then((c) => ({ r, c }))));
                if (cancel) return;
                const seen = new Map<string, ImageOption>();
                caps.forEach(({ r, c }) => {
                    if (!c) return;
                    if (!seen.has(c.date))
                        seen.set(c.date, {
                            key: `wb:${r.num}`,
                            kind: "wb",
                            label: "Histórico de satélite",
                            date: c.date,
                            release: r.date,
                            source: c.source,
                            resolution: c.resolution,
                            wb: r,
                        });
                });
                const wb = [...seen.values()];
                const all = [...proj, ...wb].sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
                setOptions(all);
                if (proj.length < 2 && all.length) {
                    setDepois(proj.length === 1 ? proj[0].key : all[all.length - 1].key);
                    const before = all.filter((o) => o.key !== (proj[0]?.key ?? all[all.length - 1].key));
                    setAntes(before.length ? before[0].key : all[0].key);
                }
            } catch {
                /* Wayback indisponível: ficam só as imagens do projecto */
            } finally {
                if (!cancel) setLoadingDates(false);
            }
        })();
        return () => {
            cancel = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sel, center]);

    const optionByKey = (key: string): ImageOption | null => {
        const o = options.find((x) => x.key === key);
        if (o) return o;
        if (key.startsWith("wb:")) {
            const r = allWb.find((x) => `wb:${x.num}` === key);
            if (r) return { key, kind: "wb", label: "Histórico de satélite", date: null, release: r.date, wb: r };
        }
        return null;
    };

    // Ao escolher uma versão Wayback fora da lista, obtém a data real de captura
    useEffect(() => {
        if (!center) return;
        [antes, depois].forEach((k) => {
            if (!k.startsWith("wb:") || options.some((o) => o.key === k)) return;
            const r = allWb.find((x) => `wb:${x.num}` === k);
            if (!r) return;
            getWaybackCapture(r, center.lon, center.lat).then((c) =>
                setOptions((prev) =>
                    prev.some((o) => o.key === k)
                        ? prev
                        : [...prev, { key: k, kind: "wb" as const, label: "Histórico de satélite", date: c?.date ?? null, release: r.date, source: c?.source, resolution: c?.resolution, wb: r }].sort(
                              (a, b) => (a.date ?? "").localeCompare(b.date ?? "")
                          )
                )
            );
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [antes, depois, center, allWb]);

    // Camadas de imagem + widget Swipe
    useEffect(() => {
        if (!view) return;
        const a = optionByKey(antes);
        const d = optionByKey(depois);
        view.map!.removeMany(imageLayers.current);
        imageLayers.current = [];
        if (swipeRef.current) {
            view.ui.remove(swipeRef.current);
            swipeRef.current.destroy();
            swipeRef.current = null;
        }
        const la = a ? layerFor(a) : null;
        const ld = d ? layerFor(d) : null;
        if (swipeOn && la && ld) {
            const layers = la === ld ? [la] : [la, ld];
            view.map!.addMany(layers, 0);
            imageLayers.current = layers;
            const sw = new Swipe({ view, leadingLayers: [la], trailingLayers: la === ld ? [] : [ld], position: pos, direction: "horizontal" });
            view.ui.add(sw);
            swipeRef.current = sw;
            const h = reactiveUtils.watch(
                () => sw.position,
                (p) => setPos(p)
            );
            return () => h.remove();
        } else if (ld || la) {
            const l = (ld || la)!;
            view.map!.add(l, 0);
            imageLayers.current = [l];
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view, swipeOn, antes, depois, allWb.length]);

    // Máscara de "sem dados" das imagens GGPEN conforme a escala (ver ajustarMascara)
    useEffect(() => {
        if (!view) return;
        const aplicar = () => imageLayers.current.forEach((l) => l.load().then(() => ajustarMascara(l, view.scale)).catch(() => undefined));
        aplicar();
        const h = reactiveUtils.watch(
            () => view.stationary && view.scale,
            (s) => s && aplicar()
        );
        return () => h.remove();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view, antes, depois, swipeOn]);

    // Enquadra o mapa na área coberta pelas imagens GGPEN escolhidas (cobrem às vezes só ~1 km)
    useEffect(() => {
        if (!view) return;
        if (!footprints.current) {
            footprints.current = new GraphicsLayer({ title: "Limites das imagens do projecto", listMode: "hide" });
            view.map!.add(footprints.current);
        }
        const fp = footprints.current;
        fp.removeAll();
        const imgs = [optionByKey(antes), optionByKey(depois)].filter((o): o is ImageOption => o?.kind === "img").map((o) => layerFor(o) as ImageryTileLayer);
        if (!imgs.length) return;
        let cancel = false;
        Promise.all(imgs.map((l) => l.load()))
            .then(() => {
                if (cancel) return;
                const exts = imgs.map((l) => l.fullExtent).filter((e): e is __esri.Extent => !!e);
                // limite de cada imagem: fora dele vê-se o mapa de fundo da Esri, não a imagem GGPEN
                exts.forEach((e) =>
                    fp.add(
                        new Graphic({
                            geometry: e,
                            symbol: { type: "simple-fill", color: [0, 0, 0, 0], outline: { color: [240, 168, 115, 0.95], width: 2, style: "dash" } } as __esri.SimpleFillSymbolProperties,
                        })
                    )
                );
                view.map!.reorder(fp, view.map!.layers.length - 1);
                if (!exts.length) return;
                // área comum às duas imagens (onde a comparação faz sentido); senão a união
                let ext = exts[0];
                for (const e of exts.slice(1)) ext = (ext.intersects(e) && ext.intersection(e)) || ext.union(e);
                view.goTo(ext.clone().expand(1.15)).catch(() => undefined);
            })
            .catch(() => undefined);
        return () => {
            cancel = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view, antes, depois]);

    useEffect(
        () => () => {
            swipeRef.current?.destroy();
        },
        []
    );

    // Medição
    useEffect(() => {
        if (!view) return;
        if (measure) {
            const m = new DistanceMeasurement2D({ view, unit: "metric" });
            view.ui.add(m, "top-right");
            measureRef.current = m;
            m.viewModel.start();
        } else if (measureRef.current) {
            view.ui.remove(measureRef.current);
            measureRef.current.destroy();
            measureRef.current = null;
        }
    }, [measure, view]);

    const a = optionByKey(antes);
    const d = optionByKey(depois);
    const describe = (o: ImageOption | null) => {
        if (!o) return { date: "—", sub: "" };
        if (o.kind === "img") return { date: fmtDateISO(o.date!), sub: `${o.label} · Imagem do projecto` };
        return {
            date: o.date ? fmtDateISO(o.date) : `versão ${fmtDateISO(o.release!)}`,
            sub: `Histórico de satélite${o.source ? ` · ${o.source}` : ""}${o.resolution ? ` · ${String(o.resolution).replace(".", ",")} m` : ""}`,
        };
    };
    const da = describe(a);
    const dd = describe(d);

    const optionLabel = (o: ImageOption) =>
        o.kind === "img"
            ? `${o.label} ${fmtDateISO(o.date!)}`
            : `Histórico — captura ${o.date ? fmtDateISO(o.date) : "?"}${o.source ? ` (${o.source})` : ""}`;

    const wbGroups = useMemo(() => {
        const g = new Map<string, WaybackRelease[]>();
        allWb.forEach((r) => {
            const y = r.date.slice(0, 4);
            if (!g.has(y)) g.set(y, []);
            g.get(y)!.push(r);
        });
        return [...g.entries()];
    }, [allWb]);

    const imageSelect = (value: string, onChange: (v: string) => void) => (
        <select className="sig-input" value={value} onChange={(e) => onChange(e.target.value)}>
            <option value="">— Seleccionar —</option>
            {options.some((o) => o.kind === "img") && (
                <optgroup label="Imagens do projecto">
                    {options
                        .filter((o) => o.kind === "img")
                        .map((o) => (
                            <option key={o.key} value={o.key}>
                                {optionLabel(o)}
                            </option>
                        ))}
                </optgroup>
            )}
            {options.some((o) => o.kind === "wb") && (
                <optgroup label="Histórico de satélite neste local">
                    {options
                        .filter((o) => o.kind === "wb")
                        .map((o) => (
                            <option key={o.key} value={o.key}>
                                {optionLabel(o)}
                            </option>
                        ))}
                </optgroup>
            )}
            {wbGroups.map(([y, rels]) => (
                <optgroup key={y} label={`Todas as versões do histórico — ${y}`}>
                    {rels.map((r) => (
                        <option key={r.num} value={`wb:${r.num}`}>
                            Versão de {fmtDateISO(r.date)}
                        </option>
                    ))}
                </optgroup>
            ))}
        </select>
    );

    const swipeVisible = swipeOn && a && d;

    // As etiquetas de data acompanham o divisor, mas ficam sempre dentro da área livre do mapa
    // (sem tapar os botões de zoom à esquerda nem os de camadas/medição à direita).
    const mapBox = useRef<HTMLDivElement>(null);
    const labA = useRef<HTMLDivElement>(null);
    const labD = useRef<HTMLDivElement>(null);
    const [dims, setDims] = useState({ w: 0, a: 0, d: 0, h: 0 });
    useLayoutEffect(() => {
        const n = {
            w: mapBox.current?.clientWidth ?? 0,
            a: labA.current?.offsetWidth ?? 0,
            d: labD.current?.offsetWidth ?? 0,
            h: Math.max(labA.current?.offsetHeight ?? 0, labD.current?.offsetHeight ?? 0),
        };
        if (n.w !== dims.w || n.a !== dims.a || n.d !== dims.d || n.h !== dims.h) setDims(n);
    });
    useEffect(() => {
        if (!mapBox.current) return;
        const ro = new ResizeObserver(() => setDims((x) => ({ ...x, w: mapBox.current?.clientWidth ?? 0 })));
        ro.observe(mapBox.current);
        return () => ro.disconnect();
    }, []);
    const TOPO = 16;
    const ESQ = 80; // coluna de botões de zoom (até ~290 px de altura)
    const DIR = 80; // botões de camadas e medição (até ~160 px de altura)
    const ABAIXO_DIR = 172; // abaixo dos botões da direita
    const GAP = 14;
    const xDiv = (pos / 100) * dims.w;
    const empilhado = TOPO + dims.h + 8;
    // Cada etiqueta fica do seu lado do divisor; se não couber, fica por baixo da outra (a seta indica o lado).
    let posA: { left: number; top: number };
    let posD: { left: number; top: number };
    const cabeA = xDiv - GAP - dims.a >= ESQ;
    const cabeD = xDiv + GAP + dims.d <= dims.w - DIR;
    const cabeDAbaixo = xDiv + GAP + dims.d <= dims.w - 12;
    // nunca por cima das colunas de botões (o divisor pode estar por baixo delas)
    const limita = (x: number, w: number) => Math.max(ESQ, Math.min(x, dims.w - 12 - w));
    if (cabeA) posA = { left: xDiv - GAP - dims.a, top: TOPO };
    else posA = { left: limita(xDiv + GAP, dims.a), top: empilhado };
    if (cabeD) posD = { left: limita(xDiv + GAP, dims.d), top: TOPO };
    else if (cabeDAbaixo) posD = { left: limita(xDiv + GAP, dims.d), top: ABAIXO_DIR };
    else posD = { left: limita(xDiv - GAP - dims.d, dims.d), top: empilhado };

    const estadoRow = rows.find((r) => r.label === "Estado da Obra");
    const estadoKey = (Object.keys(STATUS) as (keyof typeof STATUS)[]).find((k) => STATUS[k].label === estadoRow?.value);

    return (
        <div className="absolute inset-0 flex">
            {/* Lista de projectos */}
            <aside className={`relative bg-[#161624] text-white transition-all duration-300 shrink-0 border-r border-white/5 ${listOpen ? "w-[300px] xl:w-[340px] 2xl:w-[440px]" : "w-0"}`}>
                <div className={`h-full flex flex-col ${listOpen ? "" : "hidden"}`}>
                    <div className="px-5 pt-5 pb-3">
                        <div className="sig-eyebrow">Análise de Mudanças</div>
                        <div className="flex items-baseline justify-between mt-1">
                            <h2 className="text-[19px] font-bold">Estradas monitorizadas</h2>
                            <span className="text-xs text-white/45 tabular-nums">{PROJECTS.length}</span>
                        </div>
                    </div>
                    <div className="flex-1 overflow-y-auto sig-scroll px-3 pb-4 space-y-1">
                        {catErro && <p className="px-3 py-3 text-sm text-red-300">{catErro}</p>}
                        {PROJECTS.map((p, i) => {
                            const on = sel?.id === p.id;
                            return (
                                <button
                                    key={p.id}
                                    onClick={() => {
                                        setSel(p);
                                        setPanel(true);
                                        // em ecrãs pequenos recolhe a lista para dar espaço ao mapa (reabre-se pela seta)
                                        if (window.innerWidth < 1440) setListOpen(false);
                                    }}
                                    className={`group w-full flex items-center gap-3 text-left px-3 py-2.5 rounded-xl transition-all ${
                                        on ? "bg-gradient-to-r from-[#3b3a95]/70 to-[#3b3a95]/20 ring-1 ring-white/10 shadow-lg" : "hover:bg-white/5"
                                    }`}
                                    title={p.name}
                                >
                                    <span
                                        className={`w-7 h-7 shrink-0 rounded-lg text-[12px] font-bold flex items-center justify-center tabular-nums ${
                                            on ? "bg-gradient-to-br from-[#e08a4f] to-[#c4703d] text-white" : "bg-white/5 text-white/50 group-hover:text-white/80"
                                        }`}
                                    >
                                        {i + 1}
                                    </span>
                                    <span className={`flex-1 min-w-0 truncate text-[14.5px] ${on ? "font-semibold text-white" : "font-medium text-white/80"}`}>{p.name}</span>
                                    {p.images && p.images.length > 0 && (
                                        <span className="shrink-0 text-[10px] font-semibold rounded-full px-2 py-0.5 bg-emerald-400/15 text-emerald-300" title="Tem imagens do projecto">
                                            {p.images.length} img
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </div>
                <button
                    onClick={() => setListOpen((o) => !o)}
                    className="absolute top-1/2 -right-[22px] -translate-y-1/2 z-20 w-[22px] h-14 bg-[#161624]/95 backdrop-blur text-white/80 hover:text-white rounded-r-xl flex items-center justify-center border border-l-0 border-white/10 shadow-lg"
                    aria-label={listOpen ? "Recolher lista" : "Expandir lista"}
                >
                    {listOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </button>
            </aside>

            {/* Mapa */}
            <div ref={mapBox} className="relative flex-1 min-w-0">
                <div ref={ref} className="absolute inset-0" />

                <MapControls view={view} home={projExtent} className="top-5 left-7">
                    <button className={`sig-mapbtn shadow-lg rounded-xl ${panel ? "active" : ""}`} title="Análise (swipe antes / depois)" onClick={() => setPanel((p) => !p)}>
                        <ArrowLeftRight className="w-5 h-5" />
                    </button>
                </MapControls>

                <div className="absolute top-5 right-5 z-10 sig-btngroup flex flex-col">
                    <button className={`sig-mapbtn ${showVector ? "active" : ""}`} title="Mostrar/ocultar traçado da estrada" onClick={() => setShowVector((s) => !s)}>
                        <Layers className="w-5 h-5" />
                    </button>
                    <button className={`sig-mapbtn ${measure ? "active" : ""}`} title="Medir distância" onClick={() => setMeasure((m) => !m)}>
                        <Ruler className="w-5 h-5" />
                    </button>
                </div>

                {/* Etiquetas de data que acompanham o divisor do swipe */}
                {swipeVisible && (
                    <>
                        <div ref={labA} className="sig-swipe-label text-right" style={{ ...posA, visibility: dims.w ? "visible" : "hidden" }}>
                            <span className="k">◀ Antes</span>
                            <span className="d">{da.date}</span>
                            <span className="block text-[11px] text-white/65">{da.sub}</span>
                        </div>
                        <div ref={labD} className="sig-swipe-label" style={{ ...posD, visibility: dims.w ? "visible" : "hidden" }}>
                            <span className="k">Depois ▶</span>
                            <span className="d">{dd.date}</span>
                            <span className="block text-[11px] text-white/65">{dd.sub}</span>
                        </div>
                    </>
                )}
                {!swipeOn && d && (
                    <div className="sig-swipe-label" style={{ left: 84 }}>
                        <span className="k">Imagem visível</span>
                        <span className="d">{dd.date}</span>
                        <span className="block text-[11px] text-white/65">{dd.sub}</span>
                    </div>
                )}

                {/* Painel Análise */}
                {panel && (
                    <div className="sig-glass sig-in absolute bottom-[64px] left-[84px] z-20 w-[400px] max-w-[calc(100%-110px)] overflow-hidden">
                        <div className="sig-glass-head flex items-center justify-between px-5 py-3">
                            <span className="flex items-center gap-2.5">
                                <span className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center">
                                    <ArrowLeftRight className="w-4 h-4" />
                                </span>
                                <span>
                                    <span className="block text-[15px] font-bold leading-tight">Análise</span>
                                    <span className="block text-[11px] text-white/55 leading-tight">Comparação antes / depois</span>
                                </span>
                            </span>
                            <div className="flex items-center gap-1">
                                <button className="p-1.5 rounded-lg hover:bg-white/10" onClick={() => setPanelMin((m) => !m)} aria-label="Minimizar">
                                    {panelMin ? <ChevronsDown className="w-4 h-4" /> : <ChevronsUp className="w-4 h-4" />}
                                </button>
                                <button className="p-1.5 rounded-lg hover:bg-white/10" onClick={() => setPanel(false)} aria-label="Fechar">
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                        </div>
                        {!panelMin && (
                            <div className="p-5 space-y-4">
                                <label className="flex items-center justify-between cursor-pointer rounded-xl bg-white/[0.04] border border-white/5 px-3 py-2.5">
                                    <span className="text-[14px] font-medium">Comparar com divisor (swipe)</span>
                                    <span
                                        role="switch"
                                        aria-checked={swipeOn}
                                        onClick={() => setSwipeOn((s) => !s)}
                                        className={`w-11 h-6 rounded-full relative transition-colors ${swipeOn ? "bg-gradient-to-r from-[#e08a4f] to-[#c4703d]" : "bg-white/20"}`}
                                    >
                                        <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${swipeOn ? "left-[22px]" : "left-0.5"}`} />
                                    </span>
                                </label>

                                {[
                                    { titulo: swipeOn ? "Antes · lado esquerdo" : "Imagem de comparação", o: a, desc: da, v: antes, set: setAntes },
                                    { titulo: swipeOn ? "Depois · lado direito" : "Imagem visível", o: d, desc: dd, v: depois, set: setDepois },
                                ].map((x) => (
                                    <div key={x.titulo}>
                                        <div className="flex items-center justify-between mb-1.5">
                                            <span className="sig-eyebrow">{x.titulo}</span>
                                            {x.o && (
                                                <span className="text-[11px] font-semibold text-[#f0a873] flex items-center gap-1 tabular-nums">
                                                    <CalendarDays className="w-3.5 h-3.5" />
                                                    {x.desc.date}
                                                </span>
                                            )}
                                        </div>
                                        {imageSelect(x.v, x.set)}
                                    </div>
                                ))}
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        className="sig-btn sig-btn-ghost py-2 text-[13px]"
                                        onClick={() => {
                                            setAntes(depois);
                                            setDepois(antes);
                                        }}
                                    >
                                        <ArrowLeftRight className="w-4 h-4" /> Trocar lados
                                    </button>
                                    <button className="sig-btn sig-btn-ghost py-2 text-[13px]" onClick={() => projExtent && view?.goTo(projExtent)}>
                                        <Crosshair className="w-4 h-4" /> Centrar
                                    </button>
                                </div>
                                <p className="text-[11.5px] text-white/55 leading-relaxed flex gap-2">
                                    {loadingDates ? (
                                        <span className="w-3.5 h-3.5 mt-0.5 shrink-0 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                                    ) : (
                                        <Info className="w-4 h-4 shrink-0" />
                                    )}
                                    {loadingDates
                                        ? "A procurar datas de captura disponíveis para este local…"
                                        : "Arraste o divisor no mapa. As datas são as de captura da imagem; no histórico de satélite vêm dos metadados oficiais."}
                                </p>
                                {a && d && a.key === d.key && <p className="text-xs text-amber-300">Escolha duas imagens diferentes para comparar.</p>}
                            </div>
                        )}
                    </div>
                )}

                {/* Legenda */}
                {sel && (
                    <div className="sig-glass absolute bottom-8 right-5 z-10 px-4 py-3 min-w-[230px] max-w-[300px]">
                        <div className="sig-eyebrow mb-0.5">Legenda</div>
                        <div className="text-[14px] font-semibold mb-2 truncate" title={sel.name}>
                            {sel.name}
                        </div>
                        <div className="space-y-1">
                            {(classes.length ? classes : ["Traçado"]).map((c) => {
                                const rc = ROAD_CLASSES.find((r) => r.values.includes(c));
                                return (
                                    <div key={c} className="flex items-center gap-2.5 text-[13px] text-white/85">
                                        <span className="w-5 h-3.5 rounded-[4px] ring-1 ring-white/25" style={{ background: rc?.color ?? (classes.length ? "#4c81cd" : "#ff8c00") }} />
                                        {rc?.label ?? c}
                                    </div>
                                );
                            })}
                            {(a?.kind === "img" || d?.kind === "img") && (
                                <div className="flex items-center gap-2.5 text-[13px] text-white/85 pt-1 mt-1 border-t border-white/10">
                                    <span className="w-5 h-3.5 rounded-[4px] border-2 border-dashed border-[#f0a873]" />
                                    Limite da imagem do projecto
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {coords && (
                    <div className="sig-glass absolute bottom-8 left-7 z-10 !rounded-full text-[12px] font-medium px-3 py-1.5 flex items-center gap-2 tabular-nums">
                        <Crosshair className="w-3.5 h-3.5 text-[#f0a873]" /> {coords}
                    </div>
                )}
            </div>

            {/* Detalhes do projecto */}
            {sel && rows.length > 0 && (
                <aside className="sig-in w-[260px] xl:w-[300px] shrink-0 bg-[#161624] text-white overflow-y-auto sig-scroll hidden lg:block border-l border-white/5">
                    <div className="p-5 bg-gradient-to-b from-[#3b3a95]/35 to-transparent">
                        <div className="sig-eyebrow">Projecto</div>
                        <h3 className="text-[18px] font-bold leading-snug mt-1">{sel.name}</h3>
                        {estadoKey && (
                            <span
                                className="inline-flex items-center gap-1.5 mt-3 rounded-full px-2.5 py-1 text-[12px] font-semibold"
                                style={{ background: `${STATUS[estadoKey].color}22`, color: STATUS[estadoKey].color }}
                            >
                                <span className="w-1.5 h-1.5 rounded-full" style={{ background: STATUS[estadoKey].color }} />
                                {STATUS[estadoKey].label}
                            </span>
                        )}
                    </div>
                    <dl className="px-5 pb-2">
                        {rows
                            .filter((r) => r.label !== "Estado da Obra" && r.label !== "Relatório")
                            .map((r) => (
                                <div key={r.label} className="flex justify-between gap-4 py-2.5 border-b border-white/5 text-[13.5px]">
                                    <dt className="text-white/50 shrink-0">{r.label}</dt>
                                    <dd className="text-right font-medium break-words min-w-0">{r.value}</dd>
                                </div>
                            ))}
                    </dl>
                    {rows.find((r) => r.label === "Relatório" && r.link) && (
                        <div className="px-5 pt-2">
                            <a
                                href={rows.find((r) => r.label === "Relatório")!.value}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="sig-btn sig-btn-primary w-full py-2.5"
                            >
                                <FileText className="w-4 h-4" /> Abrir relatório
                            </a>
                        </div>
                    )}
                    {sel.images?.length ? (
                        <div className="px-5 py-5">
                            <div className="sig-eyebrow mb-3">Imagens do projecto</div>
                            <ol className="relative border-l border-white/10 ml-1.5 space-y-3">
                                {IMAGES.filter((i) => sel.images!.includes(i.id)).map((i) => (
                                    <li key={i.id} className="pl-4 relative">
                                        <span className="absolute -left-[5px] top-1.5 w-2.5 h-2.5 rounded-full bg-[#e08a4f] ring-4 ring-[#161624]" />
                                        <div className="text-[13px] font-semibold tabular-nums">{fmtDateISO(i.date)}</div>
                                        <div className="text-[12px] text-white/50">{i.label}</div>
                                    </li>
                                ))}
                            </ol>
                        </div>
                    ) : (
                        <div className="h-5" />
                    )}
                </aside>
            )}
        </div>
    );
}
