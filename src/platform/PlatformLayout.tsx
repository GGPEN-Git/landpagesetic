import { useEffect, useRef, useState } from "react";
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { House, SquareSplitHorizontal, MapPin, TriangleAlert, Info, Images, FilePlus2, LogOut, UserRound, Globe, Users, KeyRound, X, PenLine } from "lucide-react";
import "@arcgis/core/assets/esri/themes/dark/main.css";
import "./platform.css";
import { useAuth } from "./AuthContext";
import { api, PAPEIS, type Papel } from "./api";
import { MudarPassword } from "./pages/Login";
import { MODULOS } from "./config";

export const NAV = [
    { to: "/app", end: true, icon: House, label: "Visão Geral" },
    { to: "/app/analise", icon: SquareSplitHorizontal, label: "Análise de Mudanças" },
    { to: "/app/localizacao", icon: MapPin, label: "Localização e Perímetro" },
    { to: "/app/alertas", icon: TriangleAlert, label: "Alertas — Detecção por Satélite" },
    ...(MODULOS.repositorio ? [{ to: "/app/repositorio", icon: Images, label: "Repositório de Imagens" }] : []),
    { to: "/app/cadastro", icon: FilePlus2, label: "Cadastro de Projectos" },
    { to: "/app/guia", icon: Info, label: "Guia do Utilizador" },
    { to: "/app/utilizadores", icon: Users, label: "Utilizadores e Auditoria", papeis: ["admin"] as Papel[] },
];

const iniciais = (n: string) =>
    n
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]!.toUpperCase())
        .join("");

function Header() {
    const { user, logout } = useAuth();
    const name = user!.nome;
    const [open, setOpen] = useState(false);
    const [pwd, setPwd] = useState(false);
    const [perfil, setPerfil] = useState(false);
    const nav = useNavigate();
    const menuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const close = (e: MouseEvent) => {
            if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("mousedown", close);
        return () => document.removeEventListener("mousedown", close);
    }, []);

    return (
        <header className="sig-header h-[52px] flex items-center justify-between pl-4 pr-5 shrink-0 relative z-30">
            <div className="flex items-center gap-4 min-w-0">
                <div className="min-w-0 leading-tight">
                    <div className="text-[10px] font-semibold tracking-[0.18em] uppercase text-[#e08a4f]">Tech-Gest SIGPIP</div>
                    <h1 className="truncate text-[16px] font-semibold text-[#2f2e7a] tracking-tight">Monitoramento de Projectos de Investimento Público</h1>
                </div>
            </div>
            <div className="flex items-center gap-4 text-white" ref={menuRef}>
                <button
                    onClick={() => setOpen((o) => !o)}
                    className="flex items-center gap-3 rounded-full pl-4 pr-1 py-1 bg-white/10 hover:bg-white/15 border border-white/15 transition-colors"
                    aria-label="Menu do utilizador"
                >
                    <span className="hidden sm:flex flex-col items-end leading-tight">
                        <span className="text-[11px] text-white/65">Bem-vindo,</span>
                        <span className="text-sm font-semibold">{name}</span>
                    </span>
                    <span className="w-9 h-9 rounded-full bg-gradient-to-br from-[#e08a4f] to-[#c4703d] flex items-center justify-center text-sm font-bold shadow-inner">
                        {iniciais(name) || <UserRound className="w-5 h-5" />}
                    </span>
                </button>
                {open && (
                    <div className="sig-in absolute right-4 top-[58px] w-64 bg-white text-stone-800 rounded-2xl shadow-2xl border border-stone-200/80 overflow-hidden p-1.5">
                        <div className="px-3 py-3 mb-1 rounded-xl bg-gradient-to-br from-[#f3f2fc] to-white">
                            <div className="text-xs text-stone-400">Sessão iniciada como</div>
                            <div className="font-semibold text-sm">{name}</div>
                            <div className="text-xs text-stone-500">
                                {user!.username} · {PAPEIS[user!.papel]}
                            </div>
                        </div>
                        <button
                            onClick={() => {
                                setOpen(false);
                                setPerfil(true);
                            }}
                            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm rounded-lg hover:bg-stone-100"
                        >
                            <PenLine className="w-4 h-4" /> Editar nome
                        </button>
                        <button
                            onClick={() => {
                                setOpen(false);
                                setPwd(true);
                            }}
                            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm rounded-lg hover:bg-stone-100"
                        >
                            <KeyRound className="w-4 h-4" /> Alterar palavra-passe
                        </button>
                        <a href="/" className="flex items-center gap-2.5 px-3 py-2.5 text-sm rounded-lg hover:bg-stone-100">
                            <Globe className="w-4 h-4" /> Página inicial
                        </a>
                        <button
                            onClick={async () => {
                                await logout();
                                nav("/login");
                            }}
                            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm rounded-lg hover:bg-red-50 text-red-600"
                        >
                            <LogOut className="w-4 h-4" /> Terminar sessão
                        </button>
                    </div>
                )}
            </div>
            {perfil && (
                <div className="fixed inset-0 z-50 bg-[#0f0f1a]/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setPerfil(false)}>
                    <div className="sig-in w-full max-w-md bg-white rounded-3xl shadow-2xl p-8 relative" onClick={(e) => e.stopPropagation()}>
                        <button className="absolute top-4 right-4 text-stone-400 hover:text-stone-700" onClick={() => setPerfil(false)} aria-label="Fechar">
                            <X className="w-5 h-5" />
                        </button>
                        <h2 className="text-xl font-semibold text-stone-900 mb-1">Editar nome</h2>
                        <p className="text-sm text-stone-500 mb-4">É o nome que aparece no cabeçalho e no registo de auditoria.</p>
                        <EditarNome actual={name} onDone={() => setPerfil(false)} />
                    </div>
                </div>
            )}
            {pwd && (
                <div className="fixed inset-0 z-50 bg-[#0f0f1a]/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setPwd(false)}>
                    <div className="sig-in w-full max-w-md bg-white rounded-3xl shadow-2xl p-8 relative" onClick={(e) => e.stopPropagation()}>
                        <button className="absolute top-4 right-4 text-stone-400 hover:text-stone-700" onClick={() => setPwd(false)} aria-label="Fechar">
                            <X className="w-5 h-5" />
                        </button>
                        <h2 className="text-xl font-semibold text-stone-900 mb-4">Alterar palavra-passe</h2>
                        <MudarPassword onDone={() => setPwd(false)} />
                    </div>
                </div>
            )}
        </header>
    );
}

function EditarNome({ actual, onDone }: { actual: string; onDone: () => void }) {
    const { refresh } = useAuth();
    const [nome, setNome] = useState(actual);
    const [erro, setErro] = useState("");
    const [aGuardar, setAGuardar] = useState(false);
    return (
        <form
            onSubmit={async (e) => {
                e.preventDefault();
                setErro("");
                setAGuardar(true);
                try {
                    await api("/auth/perfil", { method: "PATCH", body: { nome } });
                    await refresh();
                    onDone();
                } catch (err) {
                    setErro(err instanceof Error ? err.message : "Não foi possível guardar.");
                } finally {
                    setAGuardar(false);
                }
            }}
            className="space-y-4"
        >
            <label className="block">
                <span className="block text-sm font-medium text-stone-700 mb-1.5">Nome</span>
                <input
                    autoFocus
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    maxLength={120}
                    className="w-full h-11 rounded-xl border border-stone-300 px-3.5 text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#5654c9]/40"
                />
            </label>
            {erro && <p className="text-sm text-red-600">{erro}</p>}
            <button type="submit" disabled={aGuardar || nome.trim().length < 2} className="sig-btn sig-btn-primary w-full justify-center py-2.5 disabled:opacity-50">
                {aGuardar ? "A guardar…" : "Guardar"}
            </button>
        </form>
    );
}

function Sidebar() {
    const { pode } = useAuth();
    return (
        <nav className="sig-sidebar w-[77px] flex flex-col items-center pt-5 pb-4 gap-2 shrink-0 z-20">
            {NAV.filter((n) => !n.papeis || pode(...n.papeis)).map(({ to, end, icon: Icon, label }) => (
                <NavLink
                    key={to}
                    to={to}
                    end={end}
                    className={({ isActive }) =>
                        `sig-nav group relative w-12 h-12 rounded-2xl flex items-center justify-center transition-all duration-200 ${
                            isActive ? "active bg-white/15 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.15)]" : "text-white/70 hover:text-white hover:bg-white/10"
                        }`
                    }
                    aria-label={label}
                >
                    <Icon className="w-[22px] h-[22px]" strokeWidth={1.7} />
                    <span className="sig-tooltip pointer-events-none absolute left-[62px] whitespace-nowrap rounded-lg text-white px-3 py-1.5 text-xs font-medium opacity-0 -translate-x-1 shadow-xl transition-all group-hover:opacity-100 group-hover:translate-x-0 z-50">
                        {label}
                    </span>
                </NavLink>
            ))}
            <div className="mt-auto text-[9px] font-semibold tracking-[0.2em] text-white/30 [writing-mode:vertical-rl] rotate-180 select-none">SETIC-FP</div>
        </nav>
    );
}

export default function PlatformLayout() {
    const { user, loading } = useAuth();
    const loc = useLocation();
    if (loading)
        return (
            <div className="h-screen flex items-center justify-center bg-[#14141f] text-white/80 sig-app">
                <span className="w-5 h-5 mr-3 rounded-full border-2 border-white/30 border-t-white animate-spin" /> A verificar sessão…
            </div>
        );
    // sem sessão, ou com troca de palavra-passe obrigatória -> página de login
    if (!user || user.mudar_password) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;

    return (
        <div className="sig-app h-screen w-screen flex flex-col overflow-hidden bg-[#14141f]">
            <Header />
            <div className="flex flex-1 min-h-0">
                <Sidebar />
                <main className="flex-1 min-w-0 relative">
                    <Outlet />
                </main>
            </div>
        </div>
    );
}
