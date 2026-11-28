import { useEffect, useRef, useState } from "react";
import { CalendarDays, MapPinned, ExternalLink, X, Plus, Trash2 } from "lucide-react";
import ImageryTileLayer from "@arcgis/core/layers/ImageryTileLayer";
import type { ImageSource } from "../config";
import { api, getEstradas, getImagens, invalidarImagens, type Estrada } from "../api";
import { useAuth } from "../AuthContext";
import { useMapView } from "../useMapView";
import { MapControls } from "../MapControls";
import { fmtDateISO } from "../lib";

function Viewer({ img, onClose }: { img: ImageSource; onClose: () => void }) {
    const { ref, view } = useMapView();
    const extent = useRef<__esri.Extent | null>(null);
    const [, force] = useState(0);
    useEffect(() => {
        if (!view) return;
        const l = new ImageryTileLayer({ url: img.url });
        view.map!.add(l);
        l.when(() => {
            extent.current = l.fullExtent!.clone().expand(1.1);
            force((n) => n + 1);
            view.goTo(extent.current);
        });
    }, [view, img]);
    return (
        <div className="fixed inset-0 z-50 bg-[#0f0f1a]/70 backdrop-blur-sm flex items-center justify-center p-6" onClick={onClose}>
            <div className="sig-app sig-in relative w-full max-w-6xl h-[80vh] bg-[#161624] rounded-3xl overflow-hidden shadow-2xl ring-1 ring-white/10" onClick={(e) => e.stopPropagation()}>
                <div className="sig-glass-head absolute top-0 inset-x-0 z-20 flex items-center justify-between text-white px-5 py-3">
                    <span className="font-medium">
                        {img.label} — {fmtDateISO(img.date)}
                    </span>
                    <button onClick={onClose} aria-label="Fechar">
                        <X className="w-5 h-5" />
                    </button>
                </div>
                <div ref={ref} className="absolute inset-0 top-12" />
                <MapControls view={view} home={extent.current} className="top-16 left-4" />
            </div>
        </div>
    );
}

function NovaImagem({ estradas, onClose, onDone }: { estradas: Estrada[]; onClose: () => void; onDone: () => void }) {
    const [f, setF] = useState({ url: "", id: "", label: "", date: "", project: "", fornecedor: "", resolucao_m: "", note: "" });
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);
    const inp = "w-full border border-stone-300 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-[#3b3a95]";

    // Ao colar o URL, preenche o identificador com o nome do serviço
    const setUrl = (url: string) => {
        const m = url.match(/services\/([^/]+)\/ImageServer/i);
        setF((x) => ({ ...x, url, id: x.id || (m ? decodeURIComponent(m[1]) : "") }));
    };

    async function submit(e: React.FormEvent) {
        e.preventDefault();
        setErr("");
        setBusy(true);
        try {
            // confirma que o serviço existe e responde
            const r = await fetch(`${f.url.replace(/\/$/, "")}?f=json`).then((x) => x.json());
            if (r.error) throw new Error(`O serviço respondeu com erro: ${r.error.message}`);
            await api("/imagens", { body: { ...f, project: f.project || null, resolucao_m: f.resolucao_m ? Number(f.resolucao_m.replace(",", ".")) : null } });
            invalidarImagens();
            onDone();
            onClose();
        } catch (e) {
            setErr((e as Error).message === "Failed to fetch" ? "Não foi possível contactar o serviço de imagem." : (e as Error).message);
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="fixed inset-0 z-50 bg-[#0f0f1a]/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
            <form onSubmit={submit} className="sig-in w-full max-w-lg bg-white rounded-3xl shadow-2xl p-8 relative space-y-3" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="absolute top-4 right-4 text-stone-400 hover:text-stone-700" onClick={onClose} aria-label="Fechar">
                    <X className="w-5 h-5" />
                </button>
                <h2 className="text-xl font-semibold text-stone-900 mb-2">Adicionar imagem de satélite</h2>
                <label className="block text-sm">
                    URL do ImageServer *
                    <input className={inp} value={f.url} onChange={(e) => setUrl(e.target.value)} placeholder="https://tiledimageservices-eu1.arcgis.com/…/ImageServer" required />
                </label>
                <div className="grid grid-cols-2 gap-3">
                    <label className="block text-sm">
                        Identificador *
                        <input className={inp} value={f.id} onChange={(e) => setF({ ...f, id: e.target.value })} required />
                    </label>
                    <label className="block text-sm">
                        Data de aquisição *
                        <input className={inp} type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required />
                    </label>
                </div>
                <label className="block text-sm">
                    Estrada / projecto
                    <select className={inp} value={f.project} onChange={(e) => setF({ ...f, project: e.target.value, label: f.label || estradas.find((x) => x.id === e.target.value)?.nome || "" })}>
                        <option value="">— Nenhum —</option>
                        {estradas.map((e) => (
                            <option key={e.id} value={e.id}>
                                {e.nome}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="block text-sm">
                    Rótulo *
                    <input className={inp} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="ex.: Camama - Viana" required />
                </label>
                <div className="grid grid-cols-2 gap-3">
                    <label className="block text-sm">
                        Fornecedor
                        <input className={inp} value={f.fornecedor} onChange={(e) => setF({ ...f, fornecedor: e.target.value })} placeholder="Vantor, Planet…" />
                    </label>
                    <label className="block text-sm">
                        Resolução (m)
                        <input className={inp} value={f.resolucao_m} onChange={(e) => setF({ ...f, resolucao_m: e.target.value })} placeholder="0,5" />
                    </label>
                </div>
                {err && <p className="text-sm text-red-600">{err}</p>}
                <button disabled={busy} className="sig-btn sig-btn-indigo w-full py-2.5">
                    {busy ? "A verificar o serviço…" : "Adicionar"}
                </button>
                <p className="text-xs text-stone-500">A imagem fica logo disponível no swipe da Análise de Mudanças para a estrada escolhida.</p>
            </form>
        </div>
    );
}

export default function Repositorio() {
    const { pode } = useAuth();
    const [open, setOpen] = useState<ImageSource | null>(null);
    const [imagens, setImagens] = useState<ImageSource[]>([]);
    const [estradas, setEstradas] = useState<Estrada[]>([]);
    const [nova, setNova] = useState(false);
    const [erro, setErro] = useState("");
    const carregar = () =>
        Promise.all([getImagens(), getEstradas()])
            .then(([i, e]) => {
                setImagens(i);
                setEstradas(e);
            })
            .catch((e) => setErro(e.message));
    useEffect(() => {
        carregar();
    }, []);
    async function remover(img: ImageSource) {
        if (!confirm(`Remover a imagem ${img.id} do repositório? (O serviço ArcGIS não é apagado.)`)) return;
        try {
            await api(`/imagens/${encodeURIComponent(img.id)}`, { method: "DELETE" });
            invalidarImagens();
            carregar();
        } catch (e) {
            setErro((e as Error).message);
        }
    }
    const sorted = [...imagens].sort((a, b) => b.date.localeCompare(a.date));
    return (
        <div className="sig-page absolute inset-0 overflow-y-auto sig-scroll">
            <div className="max-w-6xl mx-auto px-8 py-10">
                <div className="flex items-center justify-between mb-2">
                    <div>
                        <div className="text-[11px] font-semibold tracking-[0.16em] uppercase text-[#e08a4f]">Imagens de satélite</div>
                        <h2 className="sig-page-title">Repositório de Imagens</h2>
                    </div>
                    {pode("admin", "editor") && (
                        <button onClick={() => setNova(true)} className="sig-btn sig-btn-indigo px-4 py-2.5">
                            <Plus className="w-4 h-4" /> Adicionar imagem
                        </button>
                    )}
                </div>
                {erro && <p className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">{erro}</p>}
                <p className="text-stone-600 mb-8 max-w-3xl">
                    Imagens de satélite de alta resolução adquiridas para o monitoramento dos projectos. Para além destas, o módulo de Análise de
                    Mudanças disponibiliza para qualquer projecto o histórico do <b>Esri World Imagery Wayback</b> (desde 2014), com a data real de
                    captura de cada imagem.
                </p>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {sorted.map((img) => {
                        const proj = estradas.find((p) => p.id === img.project);
                        return (
                            <div key={img.id} className="sig-card hoverable sig-in overflow-hidden flex flex-col">
                                <div className="h-36 bg-gradient-to-br from-[#5654c9] via-[#3b3a95] to-[#161624] relative flex items-end justify-between p-4">
                                    <img src="/Setic.jpg" alt="" className="absolute inset-0 w-full h-full object-cover opacity-25" />
                                    <span className="relative bg-white/15 backdrop-blur-md border border-white/20 text-white text-xs font-semibold px-2.5 py-1 rounded-full flex items-center gap-1.5 tabular-nums">
                                        <CalendarDays className="w-3.5 h-3.5" /> {fmtDateISO(img.date)}
                                    </span>
                                </div>
                                <div className="p-4 flex-1 flex flex-col">
                                    <div className="font-semibold text-stone-900">{img.label}</div>
                                    <div className="text-sm text-stone-500 mb-1">{proj?.nome}</div>
                                    <div className="text-xs text-stone-400 font-mono mb-3">{img.id}</div>
                                    {img.note && <div className="text-xs text-amber-700 bg-amber-50 rounded px-2 py-1 mb-3">{img.note}</div>}
                                    <div className="mt-auto flex gap-2">
                                        <button
                                            onClick={() => setOpen(img)}
                                            className="sig-btn sig-btn-indigo flex-1 py-2 text-[13px]"
                                        >
                                            <MapPinned className="w-4 h-4" /> Ver no mapa
                                        </button>
                                        <a
                                            href={img.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="px-3 flex items-center justify-center border border-stone-300 rounded-lg text-stone-600 hover:bg-stone-50"
                                            title="Abrir serviço ArcGIS"
                                        >
                                            <ExternalLink className="w-4 h-4" />
                                        </a>
                                        {pode("admin") && (
                                            <button
                                                onClick={() => remover(img)}
                                                className="px-3 flex items-center justify-center border border-stone-300 rounded-lg text-red-600 hover:bg-red-50"
                                                title="Remover do repositório"
                                            >
                                                <Trash2 className="w-4 h-4" />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
            {open && <Viewer img={open} onClose={() => setOpen(null)} />}
            {nova && <NovaImagem estradas={estradas} onClose={() => setNova(false)} onDone={carregar} />}
        </div>
    );
}
