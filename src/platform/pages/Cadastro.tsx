import { useEffect, useMemo, useRef, useState } from "react";
import { MapPin, Route, Save, Trash2, Download, Eraser, CheckCircle2, Pencil, Lock, Search } from "lucide-react";
import FeatureLayer from "@arcgis/core/layers/FeatureLayer";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer";
import Graphic from "@arcgis/core/Graphic";
import Point from "@arcgis/core/geometry/Point";
import Polyline from "@arcgis/core/geometry/Polyline";
import SketchViewModel from "@arcgis/core/widgets/Sketch/SketchViewModel";
import * as webMercatorUtils from "@arcgis/core/geometry/support/webMercatorUtils";
import { SERVICES, STATUS, STATUS_ORDER, StatusKey, pinSvg } from "../config";
import { ANGOLA_EXTENT, useMapView } from "../useMapView";
import { MapControls } from "../MapControls";
import { clean, download, fmtMoney } from "../lib";
import { api, getProjectos, notificarProjectos, type Projecto, type ProjectoInput } from "../api";
import { useAuth } from "../AuthContext";
import { fmtLength, measureGeometry } from "../measure";

// Valores de recurso, caso a lista da BD (/api/classificacoes) não carregue
const CLASSIFICACOES = [
    "Construção de Estradas",
    "Reabilitação de Estradas",
    "Asfaltagem",
    "Terraplanagem",
    "Construção de Pontes",
    "Manutenção Rodoviária",
    "Estudo e Projecto",
];

type Form = Omit<ProjectoInput, "lon" | "lat" | "tracado">;

const vazio = (): Form => ({
    nome: "",
    descricao: "",
    classificacao: CLASSIFICACOES[0],
    natureza: null,
    provincia: "",
    municipio: "",
    comuna: "",
    abrangencia: null,
    estado: "EM_CARACTERIZACAO",
    custo: null,
    moeda: "AOA",
    data_inicio: "",
    data_fim: "",
    extensao_km: null,
    empreiteiro: "",
    fiscalizacao: "",
    relatorio_url: "",
});

function Field({ label, children, req, className = "" }: { label: string; children: React.ReactNode; req?: boolean; className?: string }) {
    return (
        <label className={`block ${className}`}>
            <span className="block text-[13px] text-white/75 mb-1">
                {label} {req && <span className="text-[#f08a4b]">*</span>}
            </span>
            {children}
        </label>
    );
}

function toGeoJSON(list: Projecto[]) {
    return {
        type: "FeatureCollection",
        features: list.map(({ lon, lat, tracado, ...props }) => ({
            type: "Feature",
            geometry: tracado && tracado.length > 1 ? { type: "LineString", coordinates: tracado } : { type: "Point", coordinates: [lon, lat] },
            properties: props,
        })),
    };
}

export default function Cadastro() {
    const { pode, user } = useAuth();
    const podeEditar = pode("admin", "editor");
    const { ref, view } = useMapView();
    const [form, setForm] = useState<Form>(vazio());
    const [editId, setEditId] = useState<string | null>(null);
    const [ponto, setPonto] = useState<{ lon: number; lat: number } | null>(null);
    const [tracado, setTracado] = useState<number[][] | null>(null);
    const [modo, setModo] = useState<"ponto" | "tracado" | null>(podeEditar ? "ponto" : null);
    const [provs, setProvs] = useState<string[]>([]);
    const [muns, setMuns] = useState<{ prov: string; mun: string }[]>([]);
    const [lista, setLista] = useState<Projecto[]>([]);
    const [classes, setClasses] = useState<string[]>(CLASSIFICACOES);
    const [busca, setBusca] = useState("");
    const [erros, setErros] = useState<string[]>([]);
    const [ok, setOk] = useState("");
    const [busy, setBusy] = useState(false);
    const gl = useRef<GraphicsLayer | null>(null);
    const savedLayer = useRef<GraphicsLayer | null>(null);
    const svm = useRef<SketchViewModel | null>(null);
    const munLayer = useRef<FeatureLayer | null>(null);
    const modoRef = useRef(modo);
    modoRef.current = modo;

    const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

    const carregar = () =>
        getProjectos()
            .then(setLista)
            .catch((e) => setErros([e.message]));

    useEffect(() => {
        api<string[]>("/classificacoes")
            .then((c) => c.length && setClasses(c))
            .catch(() => undefined);
        carregar();
        const h = () => carregar();
        window.addEventListener("sigpip:projectos", h);
        return () => window.removeEventListener("sigpip:projectos", h);
    }, []);

    // Listas oficiais de províncias e municípios (DPA)
    useEffect(() => {
        const p = new FeatureLayer({ url: SERVICES.provincias });
        p.queryFeatures({ where: "1=1", outFields: ["Nome_Prov"], returnGeometry: false })
            .then((r) => setProvs(r.features.map((f) => clean(f.attributes.Nome_Prov)).sort((a, b) => a.localeCompare(b, "pt"))))
            .catch(() => undefined);
        const m = new FeatureLayer({ url: SERVICES.municipios });
        munLayer.current = m;
        m.queryFeatures({ where: "1=1", outFields: ["Nome_Prov", "Nome_Munic"], returnGeometry: false })
            .then((r) => setMuns(r.features.map((f) => ({ prov: clean(f.attributes.Nome_Prov), mun: clean(f.attributes.Nome_Munic) }))))
            .catch(() => undefined);
    }, []);

    // Mapa: clique marca o ponto; Sketch desenha o traçado
    useEffect(() => {
        if (!view) return;
        const provincias = new FeatureLayer({
            url: SERVICES.provincias,
            popupEnabled: false,
            renderer: {
                type: "simple",
                symbol: { type: "simple-fill", color: [0, 0, 0, 0], outline: { color: [255, 230, 0, 0.9], width: 1 } },
            } as __esri.SimpleRendererProperties,
            labelingInfo: [
                {
                    labelExpressionInfo: { expression: "$feature.Nome_Prov" },
                    symbol: { type: "text", color: "white", haloColor: [0, 0, 0, 0.7], haloSize: 1, font: { size: 10, weight: "bold" } },
                } as __esri.LabelClassProperties,
            ],
        });
        const saved = new GraphicsLayer();
        const g = new GraphicsLayer();
        view.map!.addMany([provincias, saved, g]);
        gl.current = g;
        savedLayer.current = saved;
        svm.current = new SketchViewModel({
            view,
            layer: g,
            polylineSymbol: { type: "simple-line", color: [242, 140, 40, 1], width: 4 } as __esri.SimpleLineSymbolProperties,
        });
        svm.current.on("create", (e: { state: string; graphic: __esri.Graphic }) => {
            if (e.state === "complete" && e.graphic.geometry) {
                const geo = webMercatorUtils.webMercatorToGeographic(e.graphic.geometry) as Polyline;
                const path = geo.paths[0].map(([x, y]) => [Number(x.toFixed(6)), Number(y.toFixed(6))]);
                setTracado(path);
                setModo(null);
                const mid = path[Math.floor(path.length / 2)];
                setPonto((p) => p ?? { lon: mid[0], lat: mid[1] });
                measureGeometry(geo).then(({ length }) => setForm((f) => (f.extensao_km ? f : { ...f, extensao_km: Number((length / 1000).toFixed(3)) })));
            }
        });
        const h = view.on("click", async (e: { mapPoint: __esri.Point; stopPropagation: () => void }) => {
            if (modoRef.current !== "ponto") return;
            e.stopPropagation();
            const lon = Number(e.mapPoint.longitude!.toFixed(6));
            const lat = Number(e.mapPoint.latitude!.toFixed(6));
            setPonto({ lon, lat });
            try {
                const r = await munLayer.current!.queryFeatures({
                    geometry: e.mapPoint,
                    spatialRelationship: "intersects",
                    outFields: ["Nome_Prov", "Nome_Munic"],
                    returnGeometry: false,
                });
                const a = r.features[0]?.attributes;
                if (a) setForm((f) => ({ ...f, provincia: clean(a.Nome_Prov), municipio: clean(a.Nome_Munic) }));
            } catch {
                /* sem preenchimento automático */
            }
        });
        return () => {
            h.remove();
            svm.current?.destroy();
        };
    }, [view]);

    // Ponto/traçado em edição
    useEffect(() => {
        const g = gl.current;
        if (!g) return;
        g.removeAll();
        if (tracado && tracado.length > 1)
            g.add(
                new Graphic({
                    geometry: new Polyline({ paths: [tracado], spatialReference: { wkid: 4326 } }),
                    symbol: { type: "simple-line", color: [242, 140, 40, 1], width: 4 } as __esri.SimpleLineSymbolProperties,
                })
            );
        if (ponto)
            g.add(
                new Graphic({
                    geometry: new Point({ longitude: ponto.lon, latitude: ponto.lat }),
                    symbol: { type: "picture-marker", url: pinSvg(STATUS[form.estado].color), width: 24, height: 31, yoffset: 14 } as __esri.PictureMarkerSymbolProperties,
                })
            );
    }, [ponto, tracado, form.estado, view]);

    // Projectos já cadastrados no mapa
    useEffect(() => {
        const s = savedLayer.current;
        if (!s) return;
        s.removeAll();
        lista
            .filter((p) => p.id !== editId)
            .forEach((p) => {
                if (p.tracado && p.tracado.length > 1)
                    s.add(
                        new Graphic({
                            geometry: new Polyline({ paths: [p.tracado], spatialReference: { wkid: 4326 } }),
                            symbol: { type: "simple-line", color: [255, 255, 255, 0.7], width: 2.5, style: "short-dash" } as __esri.SimpleLineSymbolProperties,
                        })
                    );
                s.add(
                    new Graphic({
                        geometry: new Point({ longitude: p.lon, latitude: p.lat }),
                        symbol: { type: "picture-marker", url: pinSvg(STATUS[p.estado].color), width: 15, height: 19.5, yoffset: 9 } as __esri.PictureMarkerSymbolProperties,
                        popupTemplate: { title: p.nome, content: `${p.provincia ?? ""} · ${p.municipio ?? ""}<br/>${STATUS[p.estado].label}` },
                    })
                );
            });
    }, [lista, editId, view]);

    function iniciarTracado() {
        setModo("tracado");
        setTracado(null);
        svm.current?.create("polyline", { mode: "click" });
    }

    function limpar() {
        setForm(vazio());
        setPonto(null);
        setTracado(null);
        setEditId(null);
        setErros([]);
        setModo(podeEditar ? "ponto" : null);
        svm.current?.cancel();
    }

    async function guardar(e: React.FormEvent) {
        e.preventDefault();
        setOk("");
        const errs: string[] = [];
        if (!form.nome.trim()) errs.push("Indique o nome do projecto.");
        if (!form.provincia) errs.push("Seleccione a província.");
        if (!ponto) errs.push("Marque a localização no mapa (clique no mapa).");
        if (form.data_inicio && form.data_fim && form.data_fim < form.data_inicio) errs.push("A data de fim é anterior à data de início.");
        if (form.relatorio_url && !/^https?:\/\//.test(form.relatorio_url)) errs.push("O link do relatório deve começar por http:// ou https://");
        setErros(errs);
        if (errs.length) return;
        setBusy(true);
        try {
            const body: ProjectoInput = { ...form, lon: ponto!.lon, lat: ponto!.lat, tracado };
            if (editId) await api(`/projectos/${editId}`, { method: "PUT", body });
            else await api("/projectos", { body });
            setOk(editId ? "Projecto actualizado." : "Projecto cadastrado na base de dados. Já aparece na Visão Geral.");
            limpar();
            notificarProjectos();
        } catch (e) {
            setErros([(e as Error).message]);
        } finally {
            setBusy(false);
        }
    }

    async function eliminar(p: Projecto) {
        if (!confirm(`Eliminar "${p.nome}"? Esta acção não pode ser desfeita.`)) return;
        try {
            await api(`/projectos/${p.id}`, { method: "DELETE" });
            if (editId === p.id) limpar();
            notificarProjectos();
        } catch (e) {
            setErros([(e as Error).message]);
        }
    }

    function editar(p: Projecto) {
        setForm({
            nome: p.nome,
            descricao: p.descricao ?? "",
            classificacao: p.classificacao ?? CLASSIFICACOES[0],
            natureza: p.natureza,
            provincia: p.provincia ?? "",
            municipio: p.municipio ?? "",
            comuna: p.comuna ?? "",
            abrangencia: p.abrangencia,
            estado: p.estado,
            custo: p.custo,
            moeda: p.moeda,
            data_inicio: p.data_inicio ?? "",
            data_fim: p.data_fim ?? "",
            extensao_km: p.extensao_km,
            empreiteiro: p.empreiteiro ?? "",
            fiscalizacao: p.fiscalizacao ?? "",
            relatorio_url: p.relatorio_url ?? "",
        });
        setEditId(p.id);
        setPonto({ lon: p.lon, lat: p.lat });
        setTracado(p.tracado);
        setModo(null);
        setErros([]);
        setOk("");
        view?.goTo(
            p.tracado && p.tracado.length > 1
                ? new Polyline({ paths: [p.tracado], spatialReference: { wkid: 4326 } }).extent!.clone().expand(1.5)
                : { target: new Point({ longitude: p.lon, latitude: p.lat }), zoom: 13 }
        );
    }

    const visiveis = useMemo(() => {
        const b = busca.trim().toLowerCase();
        return lista.filter((p) => !b || `${p.nome} ${p.provincia} ${p.municipio}`.toLowerCase().includes(b));
    }, [lista, busca]);

    function exportarCSV() {
        const cols: (keyof Projecto)[] = [
            "nome", "classificacao", "provincia", "municipio", "comuna", "estado", "custo", "moeda", "data_inicio", "data_fim",
            "extensao_km", "empreiteiro", "fiscalizacao", "lat", "lon", "relatorio_url", "descricao", "origem", "criado_por", "criado_em",
        ];
        const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        const csv = [cols.join(";"), ...visiveis.map((p) => cols.map((c) => esc(c === "estado" ? STATUS[p.estado].label : p[c])).join(";"))].join("\n");
        download("projectos_sigpip.csv", "﻿" + csv, "text/csv;charset=utf-8");
    }

    const munsDaProv = muns.filter((m) => !form.provincia || m.prov === form.provincia).map((m) => m.mun);
    const podeApagar = (p: Projecto) => user?.papel === "admin" || (podeEditar && p.origem === "cadastro");

    return (
        <div className="absolute inset-0 flex">
            <aside className="w-[460px] shrink-0 bg-[#161624] text-white overflow-y-auto sig-scroll border-r border-white/5">
                {podeEditar ? (
                    <form onSubmit={guardar} className="p-6 space-y-4">
                        <div>
                            <h2 className="text-[22px] font-semibold">{editId ? "Editar projecto" : "Cadastro de novo projecto"}</h2>
                            <p className="text-sm text-white/60 mt-1">Preencha os dados e marque a localização no mapa. Pode também desenhar o traçado da estrada.</p>
                        </div>

                        <Field label="Nome do projecto" req>
                            <input className="sig-input" value={form.nome} onChange={(e) => set("nome", e.target.value)} placeholder="Ex.: Reabilitação da EN 230, troço …" />
                        </Field>
                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Classificação">
                                <select className="sig-input" value={form.classificacao ?? ""} onChange={(e) => set("classificacao", e.target.value)}>
                                    {[...new Set([...classes, form.classificacao ?? ""])].filter(Boolean).map((c) => (
                                        <option key={c}>{c}</option>
                                    ))}
                                </select>
                            </Field>
                            <Field label="Estado de execução">
                                <select className="sig-input" value={form.estado} onChange={(e) => set("estado", e.target.value as StatusKey)}>
                                    {STATUS_ORDER.map((k) => (
                                        <option key={k} value={k}>
                                            {STATUS[k].label}
                                        </option>
                                    ))}
                                </select>
                            </Field>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Província" req>
                                <select className="sig-input" value={form.provincia ?? ""} onChange={(e) => setForm((f) => ({ ...f, provincia: e.target.value, municipio: "" }))}>
                                    <option value="">— Seleccionar —</option>
                                    {[...new Set([...provs, form.provincia ?? ""])].filter(Boolean).map((p) => (
                                        <option key={p}>{p}</option>
                                    ))}
                                </select>
                            </Field>
                            <Field label="Município">
                                <select className="sig-input" value={form.municipio ?? ""} onChange={(e) => set("municipio", e.target.value)}>
                                    <option value="">— Seleccionar —</option>
                                    {[...new Set([...munsDaProv, form.municipio ?? ""])]
                                        .filter(Boolean)
                                        .sort((a, b) => a.localeCompare(b, "pt"))
                                        .map((m) => (
                                            <option key={m}>{m}</option>
                                        ))}
                                </select>
                            </Field>
                        </div>
                        <Field label="Comuna">
                            <input className="sig-input" value={form.comuna ?? ""} onChange={(e) => set("comuna", e.target.value)} />
                        </Field>
                        <div className="grid grid-cols-[1fr_90px] gap-3">
                            <Field label="Custo total">
                                <input
                                    className="sig-input"
                                    type="number"
                                    min={0}
                                    step="any"
                                    value={form.custo ?? ""}
                                    onChange={(e) => set("custo", e.target.value === "" ? null : Number(e.target.value))}
                                />
                            </Field>
                            <Field label="Moeda">
                                <select className="sig-input" value={form.moeda} onChange={(e) => set("moeda", e.target.value)}>
                                    <option>AOA</option>
                                    <option>USD</option>
                                    <option>EUR</option>
                                </select>
                            </Field>
                        </div>
                        <div className="grid grid-cols-3 gap-3">
                            <Field label="Data de início">
                                <input className="sig-input" type="date" value={form.data_inicio ?? ""} onChange={(e) => set("data_inicio", e.target.value)} />
                            </Field>
                            <Field label="Data de fim">
                                <input className="sig-input" type="date" value={form.data_fim ?? ""} onChange={(e) => set("data_fim", e.target.value)} />
                            </Field>
                            <Field label="Extensão (km)">
                                <input
                                    className="sig-input"
                                    type="number"
                                    min={0}
                                    step="any"
                                    value={form.extensao_km ?? ""}
                                    onChange={(e) => set("extensao_km", e.target.value === "" ? null : Number(e.target.value))}
                                />
                            </Field>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Empreiteiro">
                                <input className="sig-input" value={form.empreiteiro ?? ""} onChange={(e) => set("empreiteiro", e.target.value)} />
                            </Field>
                            <Field label="Fiscalização">
                                <input className="sig-input" value={form.fiscalizacao ?? ""} onChange={(e) => set("fiscalizacao", e.target.value)} />
                            </Field>
                        </div>
                        <Field label="Link do relatório (PDF)">
                            <input className="sig-input" value={form.relatorio_url ?? ""} onChange={(e) => set("relatorio_url", e.target.value)} placeholder="https://…" />
                        </Field>
                        <Field label="Descrição">
                            <textarea className="sig-input min-h-[70px]" value={form.descricao ?? ""} onChange={(e) => set("descricao", e.target.value)} />
                        </Field>

                        <div className="rounded-lg border border-white/10 p-3 space-y-2">
                            <div className="text-[13px] text-white/75">
                                Localização <span className="text-[#f08a4b]">*</span>
                            </div>
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        svm.current?.cancel();
                                        setModo("ponto");
                                    }}
                                    className={`flex-1 flex items-center justify-center gap-2 rounded py-2 text-sm ${modo === "ponto" ? "bg-[#3b3a95]" : "bg-white/10 hover:bg-white/15"}`}
                                >
                                    <MapPin className="w-4 h-4" /> Marcar ponto
                                </button>
                                <button
                                    type="button"
                                    onClick={iniciarTracado}
                                    className={`flex-1 flex items-center justify-center gap-2 rounded py-2 text-sm ${modo === "tracado" ? "bg-[#3b3a95]" : "bg-white/10 hover:bg-white/15"}`}
                                >
                                    <Route className="w-4 h-4" /> Desenhar traçado
                                </button>
                            </div>
                            <p className="text-xs text-white/60">
                                {modo === "ponto"
                                    ? "Clique no mapa para marcar o local; a província e o município são preenchidos automaticamente."
                                    : modo === "tracado"
                                      ? "Clique para adicionar vértices; duplo clique para terminar."
                                      : ""}
                            </p>
                            {ponto && (
                                <p className="text-xs text-white/80 font-mono">
                                    Lat {ponto.lat} · Lon {ponto.lon}
                                    {tracado ? ` · traçado com ${tracado.length} vértices` : ""}
                                </p>
                            )}
                        </div>

                        {erros.length > 0 && (
                            <ul className="text-sm text-red-300 bg-red-900/30 rounded p-3 list-disc pl-6">
                                {erros.map((e) => (
                                    <li key={e}>{e}</li>
                                ))}
                            </ul>
                        )}
                        {ok && (
                            <p className="text-sm text-emerald-300 flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4" /> {ok}
                            </p>
                        )}

                        <div className="flex gap-3">
                            <button disabled={busy} type="submit" className="sig-btn sig-btn-primary flex-1 py-3">
                                <Save className="w-4 h-4" /> {busy ? "A guardar…" : editId ? "Guardar alterações" : "Cadastrar projecto"}
                            </button>
                            <button type="button" onClick={limpar} className="sig-btn sig-btn-ghost px-4" title="Limpar formulário">
                                <Eraser className="w-4 h-4" />
                            </button>
                        </div>
                    </form>
                ) : (
                    <div className="p-6">
                        <h2 className="text-[22px] font-semibold flex items-center gap-2">
                            <Lock className="w-5 h-5" /> Cadastro de projectos
                        </h2>
                        <p className="text-sm text-white/60 mt-2">O seu perfil é de consulta (Leitor). Para cadastrar ou editar projectos peça o perfil Editor ao administrador.</p>
                    </div>
                )}

                {/* Lista */}
                <div className="px-6 pb-6 pt-4 border-t border-white/10">
                    <div className="flex items-center justify-between mb-2">
                        <h3 className="font-semibold">Projectos cadastrados ({visiveis.length})</h3>
                        {visiveis.length > 0 && (
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={() => download("projectos_sigpip.geojson", JSON.stringify(toGeoJSON(visiveis), null, 2), "application/geo+json")}
                                    className="text-xs bg-white/10 hover:bg-white/15 rounded px-2 py-1 flex items-center gap-1"
                                >
                                    <Download className="w-3.5 h-3.5" /> GeoJSON
                                </button>
                                <button type="button" onClick={exportarCSV} className="text-xs bg-white/10 hover:bg-white/15 rounded px-2 py-1 flex items-center gap-1">
                                    <Download className="w-3.5 h-3.5" /> CSV
                                </button>
                            </div>
                        )}
                    </div>
                    <div className="flex gap-2 mb-3">
                        <div className="relative flex-1">
                            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-white/40" />
                            <input className="sig-input !py-1.5 !pl-8 text-xs" placeholder="Procurar…" value={busca} onChange={(e) => setBusca(e.target.value)} />
                        </div>
                    </div>
                    {visiveis.length === 0 && <p className="text-sm text-white/50">Nenhum projecto.</p>}
                    <ul className="space-y-2">
                        {visiveis.map((p) => (
                            <li key={p.id} className={`rounded-xl p-3 text-sm border transition-colors ${editId === p.id ? "bg-[#3b3a95]/40 border-white/15" : "bg-white/[0.04] border-white/5 hover:bg-white/[0.07]"}`}>
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="font-semibold break-words">{p.nome}</div>
                                        <div className="text-white/60 text-xs mt-0.5">
                                            {[p.provincia, p.municipio].filter(Boolean).join(" · ")} · <span style={{ color: STATUS[p.estado].color }}>{STATUS[p.estado].label}</span>
                                            {p.custo ? ` · ${fmtMoney(p.custo, p.moeda)}` : ""}
                                        </div>
                                        <div className="text-white/40 text-[11px] mt-0.5">
                                            {p.origem === "arcgis" ? "Importado do SIGPIP/ArcGIS" : `Cadastrado por ${p.criado_por ?? "—"}`}
                                            {p.actualizado_por && p.origem === "cadastro" && p.actualizado_por !== p.criado_por ? ` · editado por ${p.actualizado_por}` : ""}
                                        </div>
                                    </div>
                                    {podeEditar && (
                                        <div className="flex gap-1 shrink-0">
                                            <button type="button" onClick={() => editar(p)} className="p-1.5 hover:bg-white/10 rounded" title="Editar">
                                                <Pencil className="w-4 h-4" />
                                            </button>
                                            {podeApagar(p) && (
                                                <button type="button" onClick={() => eliminar(p)} className="p-1.5 hover:bg-white/10 rounded text-red-300" title="Eliminar">
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                </div>
            </aside>

            <div className="relative flex-1 min-w-0">
                <div ref={ref} className={`absolute inset-0 ${modo === "ponto" ? "cursor-crosshair" : ""}`} />
                <MapControls view={view} home={ANGOLA_EXTENT} className="top-5 left-5" />
                {tracado && (
                    <div className="absolute bottom-8 left-1/2 -translate-x-1/2 z-10 bg-[#262630]/95 text-white text-sm px-4 py-2 rounded shadow">
                        Traçado desenhado{form.extensao_km ? ` · ${fmtLength(form.extensao_km * 1000)}` : ""}
                    </div>
                )}
            </div>
        </div>
    );
}
