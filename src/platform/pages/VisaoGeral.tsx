import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FileText, MapPin, RefreshCw, Search, X } from "lucide-react";
import * as reactiveUtils from "@arcgis/core/core/reactiveUtils";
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
    new PictureMarkerSymbol({
        url: pinSvg(STATUS[k].color),
        width: 19,
        height: 24.7,
        yoffset: 11,
    });

const fmtData = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");

/** Cartão do projecto (substitui o pop-up do mapa). Os dados entram como texto: sem injecção de HTML. */
function CartaoProjecto({ p, onFechar }: { p: Projecto; onFechar: () => void }) {
    const local = [p.provincia, p.municipio, p.comuna].map(clean).filter(Boolean).join(" › ");
    const campos: [string, string, string?][] = [
        ["Custo", p.custo ? fmtMoney(p.custo, p.moeda || "AOA") : "", "big full"],
        ["Início", fmtData(p.data_inicio)],
        ["Fim", fmtData(p.data_fim)],
        ["Extensão", p.extensao_km ? `${p.extensao_km.toLocaleString("pt-PT")} km` : ""],
        ["Natureza", clean(p.natureza)],
        ["Empreiteiro", clean(p.empreiteiro), "full"],
        ["Fiscalização", clean(p.fiscalizacao), "full"],
        ["Abrangência", clean(p.abrangencia), "full"],
    ];
    const relatorio = p.relatorio_url && /^https?:\/\//.test(p.relatorio_url) ? p.relatorio_url : null;
    return (
        <div className="sig-pop">
            <div className="head">
                <h3>{p.nome}</h3>
                <button onClick={onFechar} aria-label="Fechar" className="x">
                    <X className="w-4 h-4" />
                </button>
            </div>
            <div className="corpo sig-scroll">
                <div className="top">
                    <span className="pill" style={{ ["--c" as string]: STATUS[p.estado].color }}>
                        <i /> {STATUS[p.estado].label}
                    </span>
                    {clean(p.classificacao) && <span className="cls">{clean(p.classificacao)}</span>}
                </div>
                {local && (
                    <div className="loc">
                        <MapPin className="w-3.5 h-3.5 shrink-0 opacity-70" /> <span>{local}</span>
                    </div>
                )}
                <div className="grid">
                    {campos
                        .filter(([, v]) => v)
                        .map(([k, v, cls]) => (
                            <div key={k} className={`f ${cls ?? ""}`}>
                                <b>{k}</b>
                                <span>{v}</span>
                            </div>
                        ))}
                </div>
                {p.descricao && p.descricao !== p.nome && <p className="desc">{p.descricao}</p>}
            </div>
            <div className="foot">
                {relatorio && (
                    <a className="btn" href={relatorio} target="_blank" rel="noopener noreferrer">
                        <FileText className="w-3.5 h-3.5" /> Abrir relatório
                    </a>
                )}
                <span className="orig">
                    {p.origem === "arcgis" ? "Fonte: SIGPIP" : `Cadastrado por ${p.criado_por ?? "—"}`}
                    {p.actualizado_em ? ` · ${new Date(p.actualizado_em).toLocaleDateString("pt-PT")}` : ""}
                </span>
            </div>
        </div>
    );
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
    // Pesquisa de projectos (independente dos filtros)
    const [buscaAberta, setBuscaAberta] = useState(false);
    const [busca, setBusca] = useState("");
    const [buscaIdx, setBuscaIdx] = useState(0);
    const buscaInput = useRef<HTMLInputElement>(null);
    /** Projecto cujo cartão deve abrir quando o mapa terminar o zoom. */
    const popupPendente = useRef<string | null>(null);
    // Cartão do projecto seleccionado, ancorado ao pin
    const [aberto, setAberto] = useState<Ponto | null>(null);
    const [ancora, setAncora] = useState<{ x: number; y: number } | null>(null);
    const cartaoRef = useRef<HTMLDivElement>(null);
    const [cartaoH, setCartaoH] = useState(380);
    useLayoutEffect(() => {
        const h = cartaoRef.current?.offsetHeight;
        if (h && h !== cartaoH) setCartaoH(h);
    });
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
                servico.queryFeatures({
                    where: "1=1",
                    outFields: ["*"],
                    returnGeometry: true,
                    outSpatialReference: { wkid: 4326 },
                }),
                getProjectos(),
            ]);
            if (!vivo) return;
            const lista: Ponto[] = [];
            const erros: string[] = [];
            if (arc.status === "fulfilled") {
                for (const f of arc.value.features) {
                    const p = deArcgis(f.attributes, f.geometry as __esri.Point);
                    lista.push({
                        id: p.id,
                        provincia: nomeLocal(p.provincia),
                        municipio: nomeLocal(p.municipio),
                        projecto: p.nome,
                        status: p.estado,
                        geometry: f.geometry as __esri.Point,
                        dados: p,
                    });
                }
            } else erros.push("serviço de pontos monitorados indisponível");
            if (bd.status === "fulfilled") {
                for (const p of bd.value)
                    lista.push({
                        id: p.id,
                        provincia: nomeLocal(p.provincia),
                        municipio: nomeLocal(p.municipio),
                        projecto: p.nome,
                        status: p.estado,
                        geometry: new Point({ longitude: p.lon, latitude: p.lat }),
                        dados: p,
                    });
            } else erros.push("projectos cadastrados indisponíveis");
            // em caso de falha mantém os dados anteriores dessa origem
            setTodos((ant) =>
                erros.length === 2
                    ? ant
                    : [
                          ...(arc.status === "fulfilled" ? lista.filter((x) => x.dados.origem === "arcgis") : ant.filter((x) => x.dados.origem === "arcgis")),
                          ...(bd.status === "fulfilled" ? lista.filter((x) => x.dados.origem === "cadastro") : ant.filter((x) => x.dados.origem === "cadastro")),
                      ],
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
                symbol: {
                    type: "simple-fill",
                    color: [0, 0, 0, 0],
                    outline: { color: [255, 230, 0, 0.95], width: 1.3 },
                },
            } as __esri.SimpleRendererProperties,
            labelingInfo: [
                {
                    labelExpressionInfo: { expression: "$feature.Nome_Prov" },
                    maxScale: 400000, // ao aproximar, os nomes das províncias deixam de tapar os pins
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
        view.popupEnabled = false;

        provincias
            .queryFeatures({
                where: "1=1",
                outFields: ["Nome_Prov"],
                returnGeometry: true,
            })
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
    const projectos = useMemo(() => [...new Set(filtradosSemEstado.map((p) => p.projecto))].sort((a, b) => a.localeCompare(b, "pt")), [filtradosSemEstado]);
    const filtrados = useMemo(() => filtradosSemEstado.filter((p) => (!proj || p.projecto === proj) && !statusOff.has(p.status)), [filtradosSemEstado, proj, statusOff]);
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
                    }),
            ),
        );
    }, [filtrados, view]);

    // O mapa centra-se na área livre à esquerda dos indicadores (a largura segue o CSS de .sig-kpis).
    useEffect(() => {
        if (!view) return;
        const ajustar = () => {
            const vw = window.innerWidth;
            if (vw < 768) return void (view.padding = { left: 0, right: 0, top: 0, bottom: 60 });
            // abaixo de 1024 px os indicadores passam a uma faixa no topo do mapa (ver platform.css)
            if (vw < 1024) return void (view.padding = { left: 0, right: 0, top: 90, bottom: 60 });
            const clamp = (min: number, v: number, max: number) => Math.max(min, Math.min(v, max));
            const kpis = clamp(190, vw * 0.17, 260);
            view.padding = { left: 20, right: kpis + 30, top: 0, bottom: 60 };
        };
        ajustar();
        window.addEventListener("resize", ajustar);
        return () => window.removeEventListener("resize", ajustar);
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
        const pts = filtradosSemEstado.filter((p) => !proj || p.projecto === proj);
        if (!pts.length) return;
        const lons = pts.map((p) => p.geometry.longitude ?? 0);
        const lats = pts.map((p) => p.geometry.latitude ?? 0);
        const extensao = Math.max(Math.max(...lons) - Math.min(...lons), Math.max(...lats) - Math.min(...lats));
        // um projecto (ou pontos a menos de ~300 m): aproxima ao nível do edifício
        const alvo = extensao < 0.003 ? { target: pts[0].geometry, zoom: 18 } : pts.map((p) => p.geometry);
        view.goTo(alvo, { duration: 1200 })
            .then(() => {
                const id = popupPendente.current;
                popupPendente.current = null;
                const pt = id ? todos.find((x) => x.id === id) : null;
                if (pt) setAberto(pt);
            })
            .catch(() => undefined);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [prov, mun, proj, view, todos.length]);

    // Clique num pin abre o cartão; clique noutro sítio fecha-o
    const todosRef = useRef(todos);
    todosRef.current = todos;
    useEffect(() => {
        if (!view) return;
        const h = view.on("click", async (e: { x: number; y: number }) => {
            const r = await view.hitTest(e, {
                include: layerRef.current ? [layerRef.current] : [],
            });
            const hit = r.results.find((x) => x.type === "graphic") as { graphic: __esri.Graphic } | undefined;
            const id = hit?.graphic.attributes?.id;
            setAberto(id ? (todosRef.current.find((x) => x.id === id) ?? null) : null);
        });
        return () => h.remove();
    }, [view]);
    // O cartão acompanha o pin quando o mapa se move
    useEffect(() => {
        if (!view || !aberto) return setAncora(null);
        const pos = () => {
            const s = view.toScreen(aberto.geometry);
            setAncora(s ? { x: s.x, y: s.y } : null);
        };
        pos();
        const h = reactiveUtils.watch(() => [view.extent, view.width, view.height], pos);
        return () => h.remove();
    }, [view, aberto]);
    // fecha o cartão se o projecto deixar de estar visível com os filtros
    useEffect(() => {
        if (aberto && !filtrados.some((x) => x.id === aberto.id)) setAberto(null);
    }, [filtrados, aberto]);

    const total = STATUS_ORDER.reduce((n, k) => n + contagem[k], 0);

    const resultados = useMemo(() => {
        const q = norm(busca);
        if (q.length < 2) return [];
        const termos = q.split(/\s+/);
        return todos
            .filter((p) => {
                const alvo = norm(`${p.projecto} ${p.provincia} ${p.municipio} ${p.dados.classificacao ?? ""}`);
                return termos.every((t) => alvo.includes(t));
            })
            .slice(0, 8);
    }, [busca, todos]);

    function escolherProjecto(p: Ponto) {
        // preenche a cascata com a localização do projecto (vazia = "sem indicação")
        setProv(p.provincia || SEM_VALOR);
        setMun(p.municipio || SEM_VALOR);
        setProj(p.projecto);
        setStatusOff(new Set());
        popupPendente.current = p.id;
        setBusca("");
        setBuscaAberta(false);
    }

    const toggleStatus = (k: StatusKey) =>
        setStatusOff((s) => {
            const n = new Set(s);
            if (n.has(k)) n.delete(k);
            else n.add(k);
            return n;
        });
    const soEste = (k: StatusKey) => setStatusOff((s) => (s.size === STATUS_ORDER.length - 1 && !s.has(k) ? new Set() : new Set(STATUS_ORDER.filter((x) => x !== k))));

    return (
        <div className="sig-pagina-doca absolute inset-0 flex">
            {/* Filtros: painel encostado à esquerda */}
            <aside className="sig-doca sig-in">
                <div className="px-5 pt-5 pb-3 border-b border-white/5">
                    <div className="sig-eyebrow">Visão Geral</div>
                    <div className="flex items-center gap-2 mt-1">
                        <h2 className="text-[19px] font-bold flex-1">Filtros</h2>
                        <button
                            onClick={() => {
                                setBuscaAberta((o) => !o);
                                setTimeout(() => buscaInput.current?.focus(), 0);
                            }}
                            className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center transition-colors ${buscaAberta ? "bg-[#e08a4f] text-white" : "bg-white/10 hover:bg-white/15 text-white/80"}`}
                            title="Pesquisar projecto"
                            aria-label="Pesquisar projecto"
                            aria-expanded={buscaAberta}
                        >
                            <Search className="w-3.5 h-3.5" />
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
                </div>
                {buscaAberta && (
                    <div className="sig-in border-b border-white/10 p-3">
                        <div className="relative">
                            <Search className="w-4 h-4 text-white/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                                ref={buscaInput}
                                className="sig-input !pl-9 !pr-8"
                                placeholder="Nome, província, município…"
                                value={busca}
                                onChange={(e) => {
                                    setBusca(e.target.value);
                                    setBuscaIdx(0);
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === "ArrowDown") (e.preventDefault(), setBuscaIdx((i) => Math.min(i + 1, resultados.length - 1)));
                                    else if (e.key === "ArrowUp") (e.preventDefault(), setBuscaIdx((i) => Math.max(i - 1, 0)));
                                    else if (e.key === "Enter" && resultados[buscaIdx]) escolherProjecto(resultados[buscaIdx]);
                                    else if (e.key === "Escape") setBuscaAberta(false);
                                }}
                                aria-label="Pesquisar projecto"
                            />
                            {busca && (
                                <button onClick={() => setBusca("")} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-white/50 hover:text-white" aria-label="Limpar pesquisa">
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            )}
                        </div>
                        {busca.trim().length >= 2 && (
                            <ul className="mt-2 max-h-[300px] overflow-y-auto sig-scroll space-y-0.5" role="listbox">
                                {resultados.length === 0 && <li className="px-2 py-2 text-[12px] text-white/50">Nenhum projecto encontrado.</li>}
                                {resultados.map((r, i) => (
                                    <li key={r.id} role="option" aria-selected={i === buscaIdx}>
                                        <button
                                            onClick={() => escolherProjecto(r)}
                                            onMouseEnter={() => setBuscaIdx(i)}
                                            className={`w-full text-left flex gap-2.5 items-start rounded-lg px-2 py-2 ${i === buscaIdx ? "bg-white/10" : ""}`}
                                        >
                                            <img src={pinSvg(STATUS[r.status].color)} alt="" className="w-3.5 h-[18px] mt-0.5 shrink-0" />
                                            <span className="min-w-0">
                                                <span className="block text-[13px] font-medium leading-snug line-clamp-2">{r.projecto}</span>
                                                <span className="block text-[11px] text-white/50 truncate">
                                                    {[r.provincia, r.municipio].filter(Boolean).join(" › ") || "Sem localização indicada"} · {STATUS[r.status].label}
                                                </span>
                                            </span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                )}
                <div className={`sig-filtros-corpo flex flex-col overflow-y-auto sig-scroll flex-1`}>
                    {/* Em cascata: o município só fica disponível depois da província, e o projecto depois do município */}
                    {[
                        {
                            label: "Província",
                            value: prov,
                            set: (v: string) => (setProv(v), setMun(""), setProj("")),
                            opts: provincias,
                            bloqueado: "",
                        },
                        {
                            label: "Município",
                            value: mun,
                            set: (v: string) => (setMun(v), setProj("")),
                            opts: municipios,
                            bloqueado: prov ? "" : "Seleccione primeiro a província",
                        },
                        {
                            label: "Projecto",
                            value: proj,
                            set: (v: string) => ((popupPendente.current = filtradosSemEstado.find((x) => x.projecto === v)?.id ?? null), setProj(v)),
                            opts: projectos,
                            bloqueado: mun ? "" : "Seleccione primeiro o município",
                        },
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
                {actualizado && (
                    <button
                        onClick={() => carregarRef.current()}
                        title="Os pontos são lidos directamente da fonte de dados. Clique para actualizar agora."
                        className="flex items-center gap-1.5 border-t border-white/10 px-4 py-2.5 text-white/70 hover:text-white hover:bg-white/5 text-[11px] font-medium"
                    >
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> <RefreshCw className="w-3 h-3" /> Dados actualizados às{" "}
                        {actualizado.toLocaleTimeString("pt-PT", {
                            hour: "2-digit",
                            minute: "2-digit",
                        })}
                    </button>
                )}
            </aside>

            <div className="relative flex-1 min-w-0 min-h-0">
                <div ref={ref} className="absolute inset-0" />
                <MapControls view={view} home={ANGOLA_EXTENT} className="top-5 left-5 sig-controlos-m1" />

                {aberto && ancora && (
                    <div
                        ref={cartaoRef}
                        className="sig-pop-ancora"
                        style={(() => {
                            // ao lado do pin (à direita; à esquerda se não couber), centrado na vertical e dentro do mapa
                            const W = view?.width ?? 0;
                            const H = view?.height ?? 0;
                            const larg = 340;
                            const direita = ancora.x + 24 + larg <= W - 280; // 280: coluna de indicadores
                            return {
                                left: direita ? ancora.x + 24 : Math.max(12, ancora.x - 24 - larg),
                                top: Math.max(12, Math.min(ancora.y - 12 - cartaoH / 2, H - cartaoH - 70)),
                            };
                        })()}
                    >
                        <div className="sig-in">
                            <CartaoProjecto p={aberto.dados} onFechar={() => setAberto(null)} />
                        </div>
                    </div>
                )}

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
                                style={{
                                    ["--kpi" as string]: STATUS[k].color,
                                    animationDelay: `${i * 50}ms`,
                                }}
                            >
                                <div className="l font-semibold text-white/85 truncate max-w-full">{STATUS[k].label}</div>
                                <div className="n font-extrabold leading-none tabular-nums tracking-tight">{contagem[k]}</div>
                            </button>
                        );
                    })}
                    {contagem.OUTRO > 0 && <div className="shrink-0 text-white/70 text-[11px] text-center">+ {contagem.OUTRO} sem estado definido (Outro)</div>}
                </div>

                {/* Legenda: centrada no espaço livre à esquerda dos indicadores */}
                <div className="sig-legenda-faixa absolute left-5 bottom-8 z-10 flex justify-center pointer-events-none">
                    <div className="sig-glass sig-legenda pointer-events-auto flex flex-wrap items-center justify-center gap-1 p-1.5">
                        {STATUS_ORDER.map((k) => (
                            <button key={k} onClick={() => toggleStatus(k)} title="Mostrar/ocultar no mapa" className={`sig-chip ${statusOff.has(k) ? "opacity-40 line-through" : ""}`}>
                                <img src={pinSvg(STATUS[k].color)} alt="" className="w-3.5 h-[18px]" />
                                <span className="uppercase">{STATUS[k].label}</span>
                                <span className="ml-0.5 rounded-full bg-white/10 px-1.5 text-[11px] tabular-nums">{contagem[k]}</span>
                            </button>
                        ))}
                    </div>
                </div>

                {erro && (
                    <div className="sig-in absolute top-[110px] left-1/2 -translate-x-1/2 z-20 bg-[#7a1d1d]/90 backdrop-blur-md border border-red-300/20 text-white text-sm px-4 py-2 rounded-2xl shadow-2xl">
                        {erro}
                    </div>
                )}
                {!carregado && !erro && (
                    <div className="sig-glass absolute top-24 left-1/2 -translate-x-1/2 z-20 text-white text-sm px-4 py-2.5 flex items-center gap-3">
                        <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" /> A carregar projectos…
                    </div>
                )}
            </div>
        </div>
    );
}
