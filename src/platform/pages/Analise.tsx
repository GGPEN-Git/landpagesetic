import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FileText } from "lucide-react";
import Swipe from "@arcgis/core/widgets/Swipe";
import type ImageryTileLayer from "@arcgis/core/layers/ImageryTileLayer";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer";
import Graphic from "@arcgis/core/Graphic";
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
        if (v)
            rows.push({
                label,
                value: v,
                link: label === "Relatório" && /^https?:/.test(v),
            });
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
                const ps = es.map((e) => ({
                    id: e.id,
                    name: e.nome,
                    layers: e.camadas,
                    images: e.imagens,
                    extra: e.extra,
                }));
                setImages(ims);
                setProjects(ps);
            })
            .catch((e) => setCatErro(e.message));
    }, []);
    const [rows, setRows] = useState<Row[]>([]);
    const [classes, setClasses] = useState<string[]>([]);
    const [center, setCenter] = useState<{ lon: number; lat: number } | null>(null);
    const [projExtent, setProjExtent] = useState<__esri.Extent | null>(null);
    // o painel Análise está sempre presente; só pode ser minimizado
    const swipeOn = true;
    const [options, setOptions] = useState<ImageOption[]>([]);
    const [allWb, setAllWb] = useState<WaybackRelease[]>([]);
    const [antes, setAntes] = useState("");
    const [depois, setDepois] = useState("");
    const [pos, setPos] = useState(50);
    const showVector = true;
    const [loadingDates, setLoadingDates] = useState(false);
    const roadLayers = useRef<FeatureLayer[]>([]);
    const imageLayers = useRef<__esri.Layer[]>([]);
    const swipeRef = useRef<Swipe | null>(null);
    const footprints = useRef<GraphicsLayer | null>(null);
    const [trocar, setTrocar] = useState(false);
    const semImagem = useRef<GraphicsLayer | null>(null);

    useEffect(() => {
        if (view) view.ui.padding = { top: 15, right: 70, bottom: 15, left: 15 };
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
                layers
                    .slice()
                    .reverse()
                    .forEach((l) => view.map!.add(l));
                layers.forEach((l) => (l.visible = showVector));
                roadLayers.current = layers;
                const [first] = await layers[0]
                    .queryFeatures({
                        where: "1=1",
                        outFields: ["*"],
                        returnGeometry: false,
                        num: 1,
                    })
                    .then((r) => r.features);
                if (!cancel) setRows(buildRows(first?.attributes ?? {}, sel.extra));
                const cls = new Set<string>();
                for (const l of layers) {
                    if (!l.fields.some((f) => f.name === "Class_name")) continue;
                    const r = await l.queryFeatures({
                        where: "1=1",
                        outFields: ["Class_name"],
                        returnDistinctValues: true,
                        returnGeometry: false,
                    });
                    r.features.forEach((f) => clean(f.attributes.Class_name) && cls.add(clean(f.attributes.Class_name)));
                }
                if (!cancel) setClasses([...cls]);
                const exts = await Promise.all(
                    layers.map((l) =>
                        l.queryExtent({
                            where: "1=1",
                            outSpatialReference: { wkid: 4326 },
                        }),
                    ),
                );
                let ext = exts[0].extent;
                exts.slice(1).forEach((e) => e.extent && (ext = ext ? ext.union(e.extent) : e.extent));
                if (cancel || !ext) return;
                setProjExtent(ext.clone().expand(1.25));
                setCenter({ lon: ext.center.longitude!, lat: ext.center.latitude! });
                // com imagens GGPEN, o enquadramento é feito sobre a área das imagens (efeito abaixo)
                if (!sel.images?.length) view.goTo(ext.clone().expand(1.25)).catch(() => undefined);
            } catch {
                if (!cancel)
                    setRows([
                        {
                            label: "Aviso",
                            value: "Não foi possível carregar a camada deste projecto.",
                        },
                    ]);
            }
        })();
        return () => {
            cancel = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view, sel]);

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
                const caps = await Promise.all(
                    sample.map((r) =>
                        getWaybackCapture(r, center.lon, center.lat).then((c) => ({
                            r,
                            c,
                        })),
                    ),
                );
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
            if (r)
                return {
                    key,
                    kind: "wb",
                    label: "Histórico de satélite",
                    date: null,
                    release: r.date,
                    wb: r,
                };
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
                        : [
                              ...prev,
                              {
                                  key: k,
                                  kind: "wb" as const,
                                  label: "Histórico de satélite",
                                  date: c?.date ?? null,
                                  release: r.date,
                                  source: c?.source,
                                  resolution: c?.resolution,
                                  wb: r,
                              },
                          ].sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "")),
                ),
            );
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [antes, depois, center, allWb]);

    // Camadas de imagem + widget Swipe
    useEffect(() => {
        if (!view) return;
        const a = optionByKey(antes);
        const d = optionByKey(depois);
        // primeiro o swipe, depois as camadas: retirar camadas ainda ligadas ao swipe dá erro no ArcGIS (_clipLayer)
        if (swipeRef.current) {
            swipeRef.current.leadingLayers.removeAll();
            swipeRef.current.trailingLayers.removeAll();
            view.ui.remove(swipeRef.current);
            swipeRef.current.destroy();
            swipeRef.current = null;
        }
        view.map!.removeMany(imageLayers.current);
        imageLayers.current = [];
        const la = a ? layerFor(a) : null;
        const ld = d ? layerFor(d) : null;
        if (swipeOn && la && ld) {
            const layers = la === ld ? [la] : [la, ld];
            view.map!.addMany(layers, 0);
            imageLayers.current = layers;
            if (semImagem.current) view.map!.reorder(semImagem.current, 0);
            // O Swipe só é criado com as camadas já desenhadas: se a camada sair do mapa antes disso
            // (trocar depressa de estrada ou de data), o próprio ArcGIS lança um erro em _clipLayer.
            let cancelado = false;
            let h: { remove(): void } | null = null;
            Promise.all(layers.map((l) => view.whenLayerView(l)))
                .then(() => {
                    if (cancelado) return;
                    const sw = new Swipe({
                        view,
                        leadingLayers: [la],
                        trailingLayers: la === ld ? [] : [ld],
                        position: pos,
                        direction: "horizontal",
                    });
                    view.ui.add(sw);
                    swipeRef.current = sw;
                    h = reactiveUtils.watch(
                        () => sw.position,
                        (p) => setPos(p),
                    );
                })
                .catch(() => undefined);
            return () => {
                cancelado = true;
                h?.remove();
            };
        } else if (ld || la) {
            const l = (ld || la)!;
            view.map!.add(l, 0);
            imageLayers.current = [l];
        }
        if (semImagem.current) view.map!.reorder(semImagem.current, 0);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view, swipeOn, antes, depois, allWb.length]);

    // Máscara de "sem dados" das imagens GGPEN conforme a escala (ver ajustarMascara)
    useEffect(() => {
        if (!view) return;
        const aplicar = () =>
            imageLayers.current.forEach((l) =>
                l
                    .load()
                    .then(() => ajustarMascara(l, view.scale))
                    .catch(() => undefined),
            );
        aplicar();
        const h = reactiveUtils.watch(
            () => view.stationary && view.scale,
            (s) => s && aplicar(),
        );
        return () => h.remove();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view, antes, depois, swipeOn]);

    // Enquadra o mapa na área coberta pelas imagens GGPEN escolhidas (cobrem às vezes só ~1 km)
    useEffect(() => {
        if (!view) return;
        if (!footprints.current) {
            footprints.current = new GraphicsLayer({
                title: "Limites das imagens do projecto",
                listMode: "hide",
            });
            view.map!.add(footprints.current);
        }
        // Fundo escuro dentro dos limites das imagens, por baixo delas: onde uma imagem não tem
        // fotografia (margem transparente) vê-se "sem imagem" e não o mapa de fundo actual da Esri.
        if (!semImagem.current) {
            semImagem.current = new GraphicsLayer({ title: "Sem imagem", listMode: "hide" });
            view.map!.add(semImagem.current, 0);
        }
        const fundo = semImagem.current;
        fundo.removeAll();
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
                            symbol: {
                                type: "simple-fill",
                                color: [0, 0, 0, 0],
                                outline: {
                                    color: [240, 168, 115, 0.95],
                                    width: 2,
                                    style: "dash",
                                },
                            } as __esri.SimpleFillSymbolProperties,
                        }),
                    ),
                );
                exts.forEach((e) =>
                    fundo.add(
                        new Graphic({
                            geometry: e,
                            symbol: { type: "simple-fill", color: [22, 22, 36, 0.92], outline: { width: 0 } } as __esri.SimpleFillSymbolProperties,
                        }),
                    ),
                );
                view.map!.reorder(fundo, 0);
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
        [],
    );

    const a = optionByKey(antes);
    const d = optionByKey(depois);
    const describe = (o: ImageOption | null) => {
        if (!o) return { date: "—", sub: "" };
        if (o.kind === "img")
            return {
                date: fmtDateISO(o.date!),
                sub: `${o.label} · Imagem do projecto`,
            };
        return {
            date: o.date ? fmtDateISO(o.date) : `versão ${fmtDateISO(o.release!)}`,
            sub: `Histórico de satélite${o.source ? ` · ${o.source}` : ""}${o.resolution ? ` · ${String(o.resolution).replace(".", ",")} m` : ""}`,
        };
    };
    const da = describe(a);
    const dd = describe(d);

    const optionLabel = (o: ImageOption) => (o.kind === "img" ? `${fmtDateISO(o.date!)} · ${o.label}` : `${o.date ? fmtDateISO(o.date) : "?"} · Histórico${o.source ? ` (${o.source})` : ""}`);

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
        <select className="sig-select" value={value} onChange={(e) => onChange(e.target.value)}>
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

    // Cartões de data fixos: "Antes" sempre à esquerda e "Depois" sempre à direita (não acompanham o divisor).
    // Se o divisor passar por cima de um cartão, este fica transparente para não tapar a comparação.
    const mapBox = useRef<HTMLDivElement>(null);
    const labA = useRef<HTMLDivElement>(null);
    const labD = useRef<HTMLDivElement>(null);
    const [dims, setDims] = useState({ w: 0, a: 0, d: 0 });
    useLayoutEffect(() => {
        const n = {
            w: mapBox.current?.clientWidth ?? 0,
            a: labA.current?.offsetWidth ?? 0,
            d: labD.current?.offsetWidth ?? 0,
        };
        if (n.w !== dims.w || n.a !== dims.a || n.d !== dims.d) setDims(n);
    });
    useEffect(() => {
        if (!mapBox.current) return;
        const ro = new ResizeObserver(() => setDims((x) => ({ ...x, w: mapBox.current?.clientWidth ?? 0 })));
        ro.observe(mapBox.current);
        return () => ro.disconnect();
    }, []);
    const xDiv = (pos / 100) * dims.w;
    const leftA = 16; // canto inferior esquerdo
    const leftD = dims.w - 16 - dims.d; // canto inferior direito
    const tapaA = xDiv < leftA + dims.a + 8;
    const tapaD = xDiv > leftD - 8;

    const estadoRow = rows.find((r) => r.label === "Estado da Obra");
    const estadoKey = (Object.keys(STATUS) as (keyof typeof STATUS)[]).find((k) => STATUS[k].label === estadoRow?.value);

    const passo = !sel ? 1 : !a ? 2 : !d ? 3 : 4;
    // a lista de estradas aparece até escolher uma, ou quando o utilizador clica em "Trocar"
    const escolher = !sel || trocar;

    return (
        <div className="sig-pagina-doca absolute inset-0 flex">
            {/* Painel Análise: encostado à esquerda. Primeiro a lista de estradas; depois os passos */}
            <aside className="sig-doca sig-in">
                <div className="px-5 pt-5 pb-1">
                    <div className="sig-eyebrow">Análise de Mudanças</div>
                    <div className="flex items-center gap-2 mt-1">
                        <h2 className="text-[19px] font-bold flex-1">{escolher ? "Escolha a estrada" : "Análise"}</h2>
                        {escolher && sel && (
                            <button onClick={() => setTrocar(false)} className="text-[12px] font-medium text-white/70 hover:text-white bg-white/10 hover:bg-white/15 rounded-full px-3 py-1">
                                Cancelar
                            </button>
                        )}
                    </div>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto sig-scroll">
                    {!escolher && (
                        <ol className="sig-passos sig-filtros-corpo flex flex-col">
                            <li className={passo > 1 ? "feito" : "actual"}>
                                <span className="n">1</span>
                                <div className="min-w-0 flex-1">
                                    <span className="sig-eyebrow block mb-1.5">Estrada</span>
                                    <div className="flex items-center gap-2">
                                        <div className="sig-select flex items-center min-w-0 flex-1 !pr-3 cursor-default" style={{ backgroundImage: "none" }} title={sel?.name}>
                                            <span className="truncate">{sel?.name}</span>
                                        </div>
                                        <button onClick={() => setTrocar(true)} className="shrink-0 h-[40px] px-3 rounded-[10px] text-[12px] font-semibold bg-white/10 hover:bg-white/15 text-white/85">
                                            Trocar
                                        </button>
                                    </div>
                                </div>
                            </li>
                            {[
                                {
                                    n: 2,
                                    titulo: "1.ª monitorização · antes",
                                    v: antes,
                                    set: setAntes,
                                },
                                {
                                    n: 3,
                                    titulo: "2.ª monitorização · depois",
                                    v: depois,
                                    set: setDepois,
                                },
                            ].map((x) => {
                                const bloqueado = !sel || (x.n === 3 && !a);
                                return (
                                    <li key={x.n} className={bloqueado ? "bloqueado" : passo > x.n ? "feito" : "actual"}>
                                        <span className="n">{x.n}</span>
                                        <div className="min-w-0 flex-1">
                                            <span className="sig-eyebrow block mb-1.5">{x.titulo}</span>
                                            {bloqueado ? (
                                                <div className="sig-select flex items-center opacity-45 border-dashed cursor-not-allowed text-white/70 whitespace-nowrap overflow-hidden">
                                                    {!sel ? "Depois do passo 1" : "Depois do passo 2"}
                                                </div>
                                            ) : (
                                                imageSelect(x.v, x.set)
                                            )}
                                        </div>
                                    </li>
                                );
                            })}
                            {sel && loadingDates && (
                                <li className="nota">
                                    <span className="w-3.5 h-3.5 rounded-full border-2 border-white/30 border-t-white animate-spin" /> A procurar mais datas…
                                </li>
                            )}
                            {a && d && a.key === d.key && <li className="nota text-amber-300">Escolha duas datas diferentes.</li>}
                        </ol>
                    )}
                    {escolher && (
                        <div className="pt-2">
                            <div className="px-5 pb-2 flex items-baseline justify-between">
                                <span className="sig-eyebrow">Estradas</span>
                                <span className="text-xs text-white/45 tabular-nums">{PROJECTS.length}</span>
                            </div>
                            <div className="px-3 pb-4 space-y-1">
                                {catErro && <p className="px-3 py-3 text-sm text-red-300">{catErro}</p>}
                                {PROJECTS.map((p, i) => (
                                    <button
                                        key={p.id}
                                        onClick={() => (setSel(p), setTrocar(false))}
                                        className={`group w-full flex items-center gap-3 text-left px-3 py-2.5 rounded-xl transition-all hover:bg-white/5 ${p.id === sel?.id ? "bg-white/[0.07]" : ""}`}
                                        aria-current={p.id === sel?.id || undefined}
                                        title={p.name}
                                    >
                                        <span className="w-7 h-7 shrink-0 rounded-lg text-[12px] font-bold flex items-center justify-center tabular-nums bg-white/5 text-white/50 group-hover:text-white/80">
                                            {i + 1}
                                        </span>
                                        <span className="flex-1 min-w-0 truncate text-[14.5px] font-medium text-white/80 group-hover:text-white">{p.name}</span>
                                        {p.images && p.images.length > 0 && (
                                            <span className="shrink-0 text-[10px] font-semibold rounded-full px-2 py-0.5 bg-emerald-400/15 text-emerald-300" title="Tem imagens do projecto">
                                                {p.images.length} img
                                            </span>
                                        )}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </aside>

            {/* Mapa */}
            <div ref={mapBox} className="relative flex-1 min-w-0 min-h-0">
                <div ref={ref} className="absolute inset-0" />

                <MapControls view={view} home={projExtent} className="top-5 left-5" />

                {/* Cartões de data, fixos nos cantos */}
                {swipeVisible && (
                    <>
                        <div ref={labA} className={`sig-swipe-label sig-data ${tapaA ? "tapado" : ""}`} style={{ left: leftA, visibility: dims.w ? "visible" : "hidden" }}>
                            <span className="k">◀ Antes</span>
                            <span className="d">{da.date}</span>
                            <span className="block text-[11px] text-white/65">{da.sub}</span>
                        </div>
                        <div ref={labD} className={`sig-swipe-label sig-data text-right ${tapaD ? "tapado" : ""}`} style={{ left: leftD, visibility: dims.w ? "visible" : "hidden" }}>
                            <span className="k">Depois ▶</span>
                            <span className="d">{dd.date}</span>
                            <span className="block text-[11px] text-white/65">{dd.sub}</span>
                        </div>
                    </>
                )}

                {/* Legenda (como na Visão Geral), no topo: em baixo ficam os cartões de data */}
                {sel && (
                    <div className="sig-glass sig-legenda sig-legenda-topo w-max absolute left-1/2 -translate-x-1/2 top-5 z-10 flex flex-wrap items-center justify-center gap-1 p-1.5">
                        {(classes.length ? classes : ["Traçado"]).map((c) => {
                            const rc = ROAD_CLASSES.find((r) => r.values.includes(c));
                            return (
                                <span key={c} className="sig-chip">
                                    <span
                                        className="w-3.5 h-3 rounded-[3px] ring-1 ring-white/30"
                                        style={{
                                            background: rc?.color ?? (classes.length ? "#4c81cd" : "#ff8c00"),
                                        }}
                                    />
                                    <span className="uppercase">{rc?.label ?? c}</span>
                                </span>
                            );
                        })}
                        {(a?.kind === "img" || d?.kind === "img") && (
                            <span className="sig-chip">
                                <span className="w-3.5 h-3 rounded-[3px] border-2 border-dashed border-[#f0a873]" />
                                <span className="uppercase">Limite da imagem</span>
                            </span>
                        )}
                    </div>
                )}
            </div>

            {/* Detalhes do projecto */}
            {sel && rows.length > 0 && (
                <aside className="sig-in w-[260px] xl:w-[300px] shrink-0 bg-[#161624] text-white overflow-y-auto sig-scroll hidden xl:block border-l border-white/5">
                    <div className="p-5 bg-gradient-to-b from-[#3b3a95]/35 to-transparent">
                        <div className="sig-eyebrow">Projecto</div>
                        <h3 className="text-[18px] font-bold leading-snug mt-1">{sel.name}</h3>
                        {estadoKey && (
                            <span
                                className="inline-flex items-center gap-1.5 mt-3 rounded-full px-2.5 py-1 text-[12px] font-semibold"
                                style={{
                                    background: `${STATUS[estadoKey].color}22`,
                                    color: STATUS[estadoKey].color,
                                }}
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
                            <a href={rows.find((r) => r.label === "Relatório")!.value} target="_blank" rel="noopener noreferrer" className="sig-btn sig-btn-primary w-full py-2.5">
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
