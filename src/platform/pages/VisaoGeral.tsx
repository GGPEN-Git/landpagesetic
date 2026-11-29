import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, RefreshCw, SlidersHorizontal, X } from "lucide-react";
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
        ["Origem", p.origem === "arcgis" ? "SIGPIP" : `Cadastro na plataforma (${p.criado_por ?? "—"})`],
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

/** Valor do filtro para projectos sem província/município preenchido. */
const SEM_VALOR = "__sem__";
const casa = (valor: string, filtro: string) => !filtro || (filtro === SEM_VALOR ? !valor : valor === filtro);
/** Nome de província/município sem espaços repetidos ("Lunda  Norte" = "Lunda Norte"). */
const nomeLocal = (v: unknown) => clean(v).replace(/\s+/g, " ");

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
                    lista.push({ id: p.id, provincia: nomeLocal(p.provincia), municipio: nomeLocal(p.municipio), projecto: p.nome, status: p.estado, geometry: f.geometry as __esri.Point, dados: p });
                }
            } else erros.push("serviço de pontos monitorados indisponível");
            if (bd.status === "fulfilled") {
                for (const p of bd.value)
                    lista.push({ id: p.id, provincia: nomeLocal(p.provincia), municipio: nomeLocal(p.municipio), projecto: p.nome, status: p.estado, geometry: new Point({ longitude: p.lon, latitude: p.lat }), dados: p });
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

    // Lista de opções; se houver projectos sem o campo preenchido, junta "Sem … indicado" no fim
    // (senão, com os filtros em cascata, esses projectos ficariam inalcançáveis).
    const opcoes = (valores: string[]) => {
        const v = [...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt"));
        return valores.some((x) => !x) ? [...v, SEM_VALOR] : v;
    };
    const provincias = useMemo(() => opcoes(todos.map((p) => p.provincia)), [todos]);
    const municipios = useMemo(() => opcoes(todos.filter((p) => casa(p.provincia, prov)).map((p) => p.municipio)), [todos, prov]);
    const filtradosSemEstado = useMemo(() => todos.filter((p) => casa(p.provincia, prov) && casa(p.municipio, mun)), [todos, prov, mun]);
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

    // O mapa centra-se na área livre entre o painel de filtros (esq.) e os indicadores (dir.).
    // As larguras dos painéis seguem as mesmas fórmulas do CSS (.sig-filtros / .sig-kpis).
    useEffect(() => {
        if (!view) return;
        const ajustar = () => {
            const vw = window.innerWidth;
            if (vw < 768) return void (view.padding = { left: 0, right: 0, top: 0, bottom: 0 });
            const clamp = (min: number, v: number, max: number) => Math.max(min, Math.min(v, max));
            const filtros = clamp(240, vw * 0.2, 300);
            const kpis = clamp(190, vw * 0.17, 260);
            view.padding = { left: filtros + 30, right: kpis + 30, top: 0, bottom: 60 };
        };
        ajustar();
        window.addEventListener("resize", ajustar);
        return () => window.removeEventListener("resize", ajustar);
    }, [view]);

    // Em ecrãs pequenos o painel de filtros começa recolhido
    const [filtrosAbertos, setFiltrosAbertos] = useState(() => window.innerHeight >= 760 && window.innerWidth >= 1280);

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
            <MapControls view={view} home={ANGOLA_EXTENT} className="top-5 left-5 sig-apos-filtros" />

            {/* Filtros (painel esquerdo) */}
            <div className="sig-glass sig-in sig-filtros absolute top-5 left-5 z-10 hidden md:flex flex-col overflow-hidden max-h-[calc(100%-120px)]">
                <div className={`sig-glass-head flex items-center gap-2 px-4 py-3 ${filtrosAbertos ? "" : "!border-b-0"}`}>
                    <button
                        onClick={() => setFiltrosAbertos((o) => !o)}
                        className="flex items-center gap-2 flex-1 min-w-0 text-left"
                        title={filtrosAbertos ? "Recolher filtros" : "Mostrar filtros"}
                        aria-expanded={filtrosAbertos}
                    >
                        <SlidersHorizontal className="w-4 h-4 text-[#f0a873] shrink-0" />
                        <span className="text-sm font-semibold">Filtros</span>
                        {!filtrosAbertos && (prov || mun || proj) && (
                            <span className="truncate text-[11px] text-white/60">· {[prov, mun, proj].filter(Boolean).map((x) => (x === SEM_VALOR ? "sem indicação" : x)).join(" › ")}</span>
                        )}
                        <ChevronDown className={`w-4 h-4 ml-auto shrink-0 text-white/60 transition-transform ${filtrosAbertos ? "rotate-180" : ""}`} />
                    </button>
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
                <div className={`sig-filtros-corpo flex flex-col overflow-y-auto sig-scroll ${filtrosAbertos ? "" : "hidden"}`}>
                    {/* Em cascata: o município só fica disponível depois da província, e o projecto depois do município */}
                    {[
                        { label: "Província", value: prov, set: (v: string) => (setProv(v), setMun(""), setProj("")), opts: provincias, bloqueado: "" },
                        { label: "Município", value: mun, set: (v: string) => (setMun(v), setProj("")), opts: municipios, bloqueado: prov ? "" : "Seleccione primeiro a província" },
                        { label: "Projecto", value: proj, set: setProj, opts: projectos, bloqueado: mun ? "" : "Seleccione primeiro o município" },
                    ].map((f) => (
                        <label key={f.label} className={`block ${f.bloqueado ? "cursor-not-allowed" : ""}`} title={f.bloqueado || undefined}>
                            <span className={`sig-eyebrow block mb-1.5 ${f.bloqueado ? "opacity-50" : ""}`}>{f.label}</span>
                            <select className="sig-select" value={f.value} onChange={(e) => f.set(e.target.value)} disabled={!!f.bloqueado}>
                                <option value="">{f.bloqueado || "Todos"}</option>
                                {f.opts.map((o) => (
                                    <option key={o} value={o}>
                                        {o === SEM_VALOR ? (f.label === "Província" ? "Sem província indicada" : "Sem município indicado") : o.length > 70 ? o.slice(0, 70) + "…" : o}
                                    </option>
                                ))}
                            </select>
                        </label>
                    ))}
                </div>
                {actualizado && filtrosAbertos && (
                    <button
                        onClick={() => carregarRef.current()}
                        title="Os pontos são lidos directamente da fonte de dados. Clique para actualizar agora."
                        className="flex items-center gap-1.5 border-t border-white/10 px-4 py-2.5 text-white/70 hover:text-white hover:bg-white/5 text-[11px] font-medium"
                    >
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> <RefreshCw className="w-3 h-3" /> Dados actualizados às{" "}
                        {actualizado.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}
                    </button>
                )}
            </div>

            {/* KPIs */}
            <div className="sig-kpis absolute right-5 top-5 bottom-5 z-10 hidden md:flex flex-col">
                <div className="sig-glass sig-kpi-total shrink-0 text-center">
                    <div className="sig-eyebrow">Projectos monitorados</div>
                    <div className="n font-extrabold leading-tight tabular-nums">{total}</div>
                </div>
                {STATUS_ORDER.filter((k) => k !== "OUTRO").map((k, i) => {
                    const off = statusOff.has(k);
                    return (
                        <button
                            key={k}
                            onClick={() => soEste(k)}
                            title="Clique para mostrar só este estado (clique de novo para mostrar todos)"
                            className={`sig-kpi sig-kpi-plain sig-in flex-1 min-h-0 max-h-[128px] flex flex-col items-center justify-center text-center ${off ? "opacity-40 saturate-50" : ""}`}
                            style={{ ["--kpi" as string]: STATUS[k].color, animationDelay: `${i * 50}ms` }}
                        >
                            <div className="l font-semibold text-white/85 truncate max-w-full">{STATUS[k].label}</div>
                            <div className="n font-extrabold leading-none tabular-nums tracking-tight">{contagem[k]}</div>
                        </button>
                    );
                })}
                {contagem.OUTRO > 0 && (
                    <div className="shrink-0 text-white/70 text-[11px] text-center">+ {contagem.OUTRO} sem estado definido (Outro)</div>
                )}
            </div>

            {/* Legenda */}
            <div className="sig-glass sig-legenda absolute left-5 bottom-8 z-10 flex flex-wrap items-center gap-1 p-1.5">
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
