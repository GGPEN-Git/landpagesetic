import { useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, SlidersHorizontal, X } from "lucide-react";
import FeatureLayer from "@arcgis/core/layers/FeatureLayer";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer";
import Graphic from "@arcgis/core/Graphic";
import Point from "@arcgis/core/geometry/Point";
import PictureMarkerSymbol from "@arcgis/core/symbols/PictureMarkerSymbol";
import { SERVICES, STATUS, STATUS_ORDER, StatusKey, normalizeStatus, pinSvg } from "../config";
import { ANGOLA_EXTENT, useMapView } from "../useMapView";
import { MapControls } from "../MapControls";
import { clean, fmtMoney, norm } from "../lib";
import { getProjectos, type Projecto } from "../api";

interface Ponto {
    id: string;
    provincia: string;
    municipio: string;
    projecto: string;
    status: StatusKey;
    geometry: __esri.Point;
    dados: Projecto;
}

const pinSymbol = (k: StatusKey) =>
    new PictureMarkerSymbol({ url: pinSvg(STATUS[k].color), width: 15, height: 19.5, yoffset: 9 });

const fmtData = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");

function popupContent(p: Projecto) {
    const rows: [string, string][] = [
        ["Província", clean(p.provincia)],
        ["Município", clean(p.municipio)],
        ["Comuna", clean(p.comuna)],
        ["Classificação", clean(p.classificacao)],
        ["Natureza", clean(p.natureza)],
        ["Estado", STATUS[p.estado].label],
        ["Custo", fmtMoney(p.custo, p.moeda || "AOA")],
        ["Extensão", p.extensao_km ? `${p.extensao_km.toLocaleString("pt-PT")} km` : ""],
        ["Abrangência", clean(p.abrangencia)],
        ["Data de início", fmtData(p.data_inicio)],
        ["Data de fim", fmtData(p.data_fim)],
        ["Empreiteiro", clean(p.empreiteiro)],
        ["Origem", p.origem === "arcgis" ? "Serviço ArcGIS (SIGPIP)" : `Cadastro na plataforma (${p.criado_por ?? "—"})`],
        ["Última edição", p.actualizado_em ? new Date(p.actualizado_em).toLocaleDateString("pt-PT") : ""],
    ];
    const el = document.createElement("div");
    const table = document.createElement("table");
    table.className = "esri-widget__table";
    for (const [k, v] of rows.filter(([, v]) => v)) {
        const tr = table.insertRow();
        const th = document.createElement("th");
        th.className = "esri-feature-fields__field-header";
        th.textContent = k;
        const td = document.createElement("td");
        td.className = "esri-feature-fields__field-data";
        td.textContent = v; // textContent: sem injecção de HTML vindo da BD
        tr.append(th, td);
    }
    el.appendChild(table);
    if (p.descricao && p.descricao !== p.nome) {
        const d = document.createElement("p");
        d.style.cssText = "margin-top:8px;opacity:.85";
        d.textContent = p.descricao;
        el.appendChild(d);
    }
    if (p.relatorio_url && /^https?:\/\//.test(p.relatorio_url)) {
        const a = document.createElement("a");
        a.href = p.relatorio_url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = "Abrir relatório de monitoramento (PDF)";
        a.style.cssText = "display:inline-block;margin-top:10px;color:#9ec5ff;text-decoration:underline";
        el.appendChild(a);
    }
    return el;
}

const isoDePt = (s: unknown) => {
    const m = clean(s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
};

/** Converte um registo do serviço pontos_monitorados_setic para o formato usado na plataforma. */
function deArcgis(a: Record<string, unknown>, g: __esri.Point): Projecto {
    const desc = clean(a.Descricao);
    const custo = Number(a.Cust_valor);
    const v = (x: unknown) => clean(x) || null;
    return {
        id: `arcgis-${a.GlobalID ?? a.FID}`,
        nome: desc || `${clean(a.Classifica) || "Projecto"} — ${clean(a.Municipio) || clean(a.Provincia) || "sem localização"}`,
        descricao: desc || null,
        classificacao: v(a.Classifica),
        natureza: v(a.Nature_des),
        provincia: v(a.Provincia),
        municipio: v(a.Municipio),
        comuna: v(a.Comuna),
        abrangencia: v(a.Abrang_Ref),
        estado: normalizeStatus(a.Estad_Exec),
        custo: isFinite(custo) && custo > 0 ? custo : null,
        moeda: clean(a.Cod_Moeda) || "AOA",
        data_inicio: isoDePt(a.Data),
        data_fim: null,
        extensao_km: null,
        empreiteiro: null,
        fiscalizacao: null,
        relatorio_url: v(a.Relatorio),
        origem: "arcgis",
        sigpip_id: v(a.Data_id),
        lon: g.longitude ?? 0,
        lat: g.latitude ?? 0,
        tracado: null,
        criado_em: a.CreationDa ? new Date(a.CreationDa as number).toISOString() : "",
        actualizado_em: a.EditDate ? new Date(a.EditDate as number).toISOString() : "",
        criado_por: v(a.Creator),
        actualizado_por: v(a.Editor),
    };
}

export default function VisaoGeral() {
    const { ref, view } = useMapView({ popupDock: false });
    const [todos, setTodos] = useState<Ponto[]>([]);
    const [carregado, setCarregado] = useState(false);
    const [prov, setProv] = useState("");
    const [mun, setMun] = useState("");
    const [proj, setProj] = useState("");
    const [statusOff, setStatusOff] = useState<Set<StatusKey>>(new Set());
    const [erro, setErro] = useState("");
    const layerRef = useRef<GraphicsLayer | null>(null);
    const provGeoms = useRef<Map<string, __esri.Geometry>>(new Map());

    // Pontos monitorados lidos AO VIVO do serviço ArcGIS + projectos cadastrados na plataforma (BD).
    // Relê periodicamente para mostrar as actualizações feitas no ArcGIS sem recarregar a página.
    const [actualizado, setActualizado] = useState<Date | null>(null);
    const carregarRef = useRef<() => void>(() => undefined);
    useEffect(() => {
        let vivo = true;
        const servico = new FeatureLayer({ url: SERVICES.pontos });
        const carregar = async () => {
            const [arc, bd] = await Promise.allSettled([
                servico.queryFeatures({ where: "1=1", outFields: ["*"], returnGeometry: true, outSpatialReference: { wkid: 4326 } }),
                getProjectos(),
            ]);
            if (!vivo) return;
            const lista: Ponto[] = [];
            const erros: string[] = [];
            if (arc.status === "fulfilled") {
                for (const f of arc.value.features) {
                    const p = deArcgis(f.attributes, f.geometry as __esri.Point);
                    lista.push({ id: p.id, provincia: clean(p.provincia), municipio: clean(p.municipio), projecto: p.nome, status: p.estado, geometry: f.geometry as __esri.Point, dados: p });
                }
            } else erros.push("serviço ArcGIS de pontos monitorados indisponível");
            if (bd.status === "fulfilled") {
                for (const p of bd.value)
                    lista.push({ id: p.id, provincia: clean(p.provincia), municipio: clean(p.municipio), projecto: p.nome, status: p.estado, geometry: new Point({ longitude: p.lon, latitude: p.lat }), dados: p });
            } else erros.push("projectos cadastrados indisponíveis");
            // em caso de falha mantém os dados anteriores dessa origem
            setTodos((ant) =>
                erros.length === 2
                    ? ant
                    : [
                          ...(arc.status === "fulfilled" ? lista.filter((x) => x.dados.origem === "arcgis") : ant.filter((x) => x.dados.origem === "arcgis")),
                          ...(bd.status === "fulfilled" ? lista.filter((x) => x.dados.origem === "cadastro") : ant.filter((x) => x.dados.origem === "cadastro")),
                      ]
            );
            setErro(erros.length ? `Atenção: ${erros.join(" e ")}. A tentar de novo automaticamente.` : "");
            if (!erros.length) setActualizado(new Date());
            setCarregado(true);
        };
        carregarRef.current = carregar;
        carregar();
        const t = window.setInterval(carregar, 2 * 60 * 1000);
        window.addEventListener("sigpip:projectos", carregar);
        return () => {
            vivo = false;
            window.clearInterval(t);
            window.removeEventListener("sigpip:projectos", carregar);
        };
    }, []);

    // Camadas
    useEffect(() => {
        if (!view) return;
        const provincias = new FeatureLayer({
            url: SERVICES.provincias,
            outFields: ["Nome_Prov"],
            popupEnabled: false,
            renderer: {
                type: "simple",
                symbol: { type: "simple-fill", color: [0, 0, 0, 0], outline: { color: [255, 230, 0, 0.95], width: 1.3 } },
            } as __esri.SimpleRendererProperties,
            labelingInfo: [
                {
                    labelExpressionInfo: { expression: "$feature.Nome_Prov" },
                    symbol: {
                        type: "text",
                        color: "white",
                        haloColor: [0, 0, 0, 0.75],
                        haloSize: 1.2,
                        font: { size: 11, weight: "bold", family: "Arial" },
                    },
                } as __esri.LabelClassProperties,
            ],
        });
        const layer = new GraphicsLayer({ title: "Projectos monitorados" });
        view.map!.addMany([provincias, layer]);
        layerRef.current = layer;

        provincias
            .queryFeatures({ where: "1=1", outFields: ["Nome_Prov"], returnGeometry: true })
            .then((fs) => fs.features.forEach((f) => provGeoms.current.set(norm(f.attributes.Nome_Prov), f.geometry!)))
            .catch(() => undefined);
    }, [view]);

    const provincias = useMemo(() => [...new Set(todos.map((p) => p.provincia).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt")), [todos]);
    const municipios = useMemo(
        () =>
            [...new Set(todos.filter((p) => !prov || p.provincia === prov).map((p) => p.municipio).filter(Boolean))].sort((a, b) =>
                a.localeCompare(b, "pt")
            ),
        [todos, prov]
    );
    const filtradosSemEstado = useMemo(
        () => todos.filter((p) => (!prov || p.provincia === prov) && (!mun || p.municipio === mun)),
        [todos, prov, mun]
    );
    const projectos = useMemo(
        () => [...new Set(filtradosSemEstado.map((p) => p.projecto))].sort((a, b) => a.localeCompare(b, "pt")),
        [filtradosSemEstado]
    );
    const filtrados = useMemo(
        () => filtradosSemEstado.filter((p) => (!proj || p.projecto === proj) && !statusOff.has(p.status)),
        [filtradosSemEstado, proj, statusOff]
    );
    const contagem = useMemo(() => {
        const c = Object.fromEntries(STATUS_ORDER.map((k) => [k, 0])) as Record<StatusKey, number>;
        filtradosSemEstado.filter((p) => !proj || p.projecto === proj).forEach((p) => c[p.status]++);
        return c;
    }, [filtradosSemEstado, proj]);

    // Aplica o filtro ao mapa
    useEffect(() => {
        const layer = layerRef.current;
        if (!layer || !view) return;
        layer.removeAll();
        layer.addMany(
            filtrados.map(
                (p) =>
                    new Graphic({
                        geometry: p.geometry,
                        symbol: pinSymbol(p.status),
                        attributes: { id: p.id },
                        popupTemplate: { title: p.dados.nome, content: () => popupContent(p.dados) },
                    })
            )
        );
    }, [filtrados, view]);

    // O mapa centra-se na área livre entre o painel de filtros (esq.) e os indicadores (dir.)
    useEffect(() => {
        if (view && window.innerWidth >= 768) view.padding = { left: 330, right: 290, top: 0, bottom: 50 };
    }, [view]);

    // Zoom ao filtro
    useEffect(() => {
        if (!view || !todos.length) return;
        if (!prov && !mun && !proj) {
            view.goTo(ANGOLA_EXTENT).catch(() => undefined);
            return;
        }
        const pg = provGeoms.current.get(norm(prov));
        if (prov && !mun && !proj && pg) {
            view.goTo(pg).catch(() => undefined);
            return;
        }
        const geoms = filtradosSemEstado.filter((p) => !proj || p.projecto === proj).map((p) => p.geometry);
        if (geoms.length === 1) view.goTo({ target: geoms[0], zoom: 13 }).catch(() => undefined);
        else if (geoms.length) view.goTo(geoms).catch(() => undefined);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [prov, mun, proj, view, todos.length]);

    const total = STATUS_ORDER.reduce((n, k) => n + contagem[k], 0);

    const toggleStatus = (k: StatusKey) =>
        setStatusOff((s) => {
            const n = new Set(s);
            if (n.has(k)) n.delete(k);
            else n.add(k);
            return n;
        });
    const soEste = (k: StatusKey) => setStatusOff((s) => (s.size === STATUS_ORDER.length - 1 && !s.has(k) ? new Set() : new Set(STATUS_ORDER.filter((x) => x !== k))));

    return (
        <div className="absolute inset-0">
            <div ref={ref} className="absolute inset-0" />
            <MapControls view={view} home={ANGOLA_EXTENT} className="top-5 left-5 md:left-[340px]" />

            {/* Filtros (painel esquerdo) */}
            <div className="sig-glass sig-in absolute top-5 left-5 z-10 w-[300px] hidden md:flex flex-col overflow-hidden">
                <div className="sig-glass-head flex items-center gap-2 px-4 py-3">
                    <SlidersHorizontal className="w-4 h-4 text-[#f0a873]" />
                    <span className="text-sm font-semibold flex-1">Filtros</span>
                    {(prov || mun || proj || statusOff.size > 0) && (
                        <button
                            onClick={() => {
                                setProv("");
                                setMun("");
                                setProj("");
                                setStatusOff(new Set());
                            }}
                            className="flex items-center gap-1 text-[11px] font-medium text-white/75 hover:text-white bg-white/10 hover:bg-white/15 rounded-full px-2.5 py-1"
                            title="Limpar filtros"
                        >
                            <X className="w-3 h-3" /> Limpar
                        </button>
                    )}
                </div>
                <div className="flex flex-col gap-3 p-4">
                    {[
                        { label: "Província", value: prov, set: (v: string) => (setProv(v), setMun(""), setProj("")), opts: provincias },
                        { label: "Município", value: mun, set: (v: string) => (setMun(v), setProj("")), opts: municipios },
                        { label: "Projecto", value: proj, set: setProj, opts: projectos },
                    ].map((f) => (
                        <label key={f.label} className="block">
                            <span className="sig-eyebrow block mb-1.5">{f.label}</span>
                            <select className="sig-select" value={f.value} onChange={(e) => f.set(e.target.value)}>
                                <option value="">Todos</option>
                                {f.opts.map((o) => (
                                    <option key={o} value={o}>
                                        {o.length > 70 ? o.slice(0, 70) + "…" : o}
                                    </option>
                                ))}
                            </select>
                        </label>
                    ))}
                </div>
                {actualizado && (
                    <button
                        onClick={() => carregarRef.current()}
                        title="Os pontos são lidos directamente do serviço ArcGIS. Clique para reler agora."
                        className="flex items-center gap-1.5 border-t border-white/10 px-4 py-2.5 text-white/70 hover:text-white hover:bg-white/5 text-[11px] font-medium"
                    >
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> <RefreshCw className="w-3 h-3" /> Dados ArcGIS · actualizado às{" "}
                        {actualizado.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}
                    </button>
                )}
            </div>

            {/* KPIs */}
            <div className="absolute right-5 top-5 bottom-5 z-10 w-[260px] hidden md:flex flex-col gap-3">
                <div className="sig-glass px-4 py-3 text-center">
                    <div className="sig-eyebrow">Projectos monitorados</div>
                    <div className="text-[28px] font-extrabold leading-tight tabular-nums">{total}</div>
                </div>
                {STATUS_ORDER.filter((k) => k !== "OUTRO").map((k, i) => {
                    const off = statusOff.has(k);
                    return (
                        <button
                            key={k}
                            onClick={() => soEste(k)}
                            title="Clique para mostrar só este estado (clique de novo para mostrar todos)"
                            className={`sig-kpi sig-kpi-plain sig-in flex-1 min-h-[78px] max-h-[128px] flex flex-col items-center justify-center gap-2 text-center ${off ? "opacity-40 saturate-50" : ""}`}
                            style={{ ["--kpi" as string]: STATUS[k].color, animationDelay: `${i * 50}ms` }}
                        >
                            <div className="text-[13px] font-semibold text-white/85">{STATUS[k].label}</div>
                            <div className="text-[clamp(30px,5vh,46px)] font-extrabold leading-none tabular-nums tracking-tight">{contagem[k]}</div>
                        </button>
                    );
                })}
                {contagem.OUTRO > 0 && (
                    <div className="text-white/70 text-[11px] text-center">+ {contagem.OUTRO} sem estado definido (Outro)</div>
                )}
            </div>

            {/* Legenda */}
            <div className="sig-glass absolute left-5 bottom-8 z-10 flex flex-wrap items-center gap-1 p-1.5 max-w-[calc(100%-320px)]">
                {STATUS_ORDER.map((k) => (
                    <button
                        key={k}
                        onClick={() => toggleStatus(k)}
                        title="Mostrar/ocultar no mapa"
                        className={`sig-chip ${statusOff.has(k) ? "opacity-40 line-through" : ""}`}
                    >
                        <img src={pinSvg(STATUS[k].color)} alt="" className="w-3.5 h-[18px]" />
                        <span className="uppercase">{STATUS[k].label}</span>
                        <span className="ml-0.5 rounded-full bg-white/10 px-1.5 text-[11px] tabular-nums">{contagem[k]}</span>
                    </button>
                ))}
            </div>

            {erro && (
                <div className="sig-in absolute top-[110px] left-1/2 -translate-x-1/2 z-20 bg-[#7a1d1d]/90 backdrop-blur-md border border-red-300/20 text-white text-sm px-4 py-2 rounded-2xl shadow-2xl">{erro}</div>
            )}
            {!carregado && !erro && (
                <div className="sig-glass absolute top-24 left-1/2 -translate-x-1/2 z-20 text-white text-sm px-4 py-2.5 flex items-center gap-3"><span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" /> A carregar projectos…</div>
            )}
        </div>
    );
}
