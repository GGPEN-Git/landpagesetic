import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Lock, User, Satellite, KeyRound } from "lucide-react";
import { useAuth } from "../AuthContext";
import { api } from "../api";
import "../platform.css";

function Logos() {
    return (
        <div className="flex items-center justify-center gap-4 px-6 py-5 border-b border-stone-100">
            <img src="/GGPEN_LOGO-scaled (1).png" alt="GGPEN" className="h-8" />
            <img src="/setic_logo_nobackgd.png" alt="SETIC-FP" className="h-10" />
            <img src="/dnoe.png" alt="DNOE" className="h-7" />
            <img src="/dnip.png" alt="DNIP" className="h-5" />
        </div>
    );
}

function Campo({ label, icon: Icon, ...props }: { label: string; icon: typeof User } & React.InputHTMLAttributes<HTMLInputElement>) {
    return (
        <label className="block mb-4">
            <span className="text-sm font-medium text-stone-700">{label}</span>
            <div className="mt-1.5 flex items-center border border-stone-200 bg-stone-50/70 rounded-xl px-3 transition focus-within:bg-white focus-within:border-[#e08a4f] focus-within:ring-4 focus-within:ring-[#e08a4f]/15">
                <Icon className="w-4 h-4 text-stone-400" />
                <input className="flex-1 px-2 py-2.5 outline-none bg-transparent" {...props} />
            </div>
        </label>
    );
}

/** Formulário de troca de palavra-passe (usado no 1.º login e no menu do utilizador). */
export function MudarPassword({ onDone, obrigatorio }: { onDone: () => void; obrigatorio?: boolean }) {
    const { refresh } = useAuth();
    const [actual, setActual] = useState("");
    const [nova, setNova] = useState("");
    const [conf, setConf] = useState("");
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);

    async function submit(e: React.FormEvent) {
        e.preventDefault();
        setErr("");
        if (nova !== conf) return setErr("As palavras-passe novas não coincidem.");
        setBusy(true);
        try {
            await api("/auth/password", { body: { actual, nova } });
            await refresh();
            onDone();
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setBusy(false);
        }
    }

    return (
        <form onSubmit={submit}>
            {obrigatorio && (
                <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-4">
                    É o seu primeiro acesso (ou a palavra-passe foi redefinida). Escolha uma palavra-passe nova para continuar.
                </p>
            )}
            <Campo label="Palavra-passe actual" icon={Lock} type="password" value={actual} onChange={(e) => setActual(e.target.value)} autoComplete="current-password" required />
            <Campo label="Nova palavra-passe" icon={KeyRound} type="password" value={nova} onChange={(e) => setNova(e.target.value)} autoComplete="new-password" required />
            <Campo label="Confirmar nova palavra-passe" icon={KeyRound} type="password" value={conf} onChange={(e) => setConf(e.target.value)} autoComplete="new-password" required />
            <p className="text-xs text-stone-500 -mt-2 mb-3">Mínimo 10 caracteres, com letras e números.</p>
            {err && <p className="text-sm text-red-600 mb-2">{err}</p>}
            <button disabled={busy} className="sig-btn sig-btn-primary w-full py-3 !rounded-full">
                {busy ? "A guardar…" : "Guardar nova palavra-passe"}
            </button>
        </form>
    );
}

export default function Login() {
    const nav = useNavigate();
    const loc = useLocation();
    const { user, loading, login } = useAuth();
    const from = (loc.state as { from?: string } | null)?.from || "/app";
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);

    if (!loading && user && !user.mudar_password) return <Navigate to={from} replace />;

    async function submit(e: React.FormEvent) {
        e.preventDefault();
        setErr("");
        if (!username.trim() || !password) return setErr("Introduza o utilizador e a palavra-passe.");
        setBusy(true);
        try {
            const u = await login(username.trim(), password);
            if (!u.mudar_password) nav(from, { replace: true });
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="min-h-screen relative flex items-center justify-center p-4 font-sans">
            <div className="absolute inset-0">
                <img src="/estrada_curva.jpg" alt="" className="w-full h-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-br from-[#2a1206]/90 via-black/70 to-[#3b3a95]/80" />
            </div>

            <a href="/" className="absolute top-6 left-6 z-10 text-white/80 hover:text-white flex items-center gap-2 text-sm">
                <ArrowLeft className="w-4 h-4" /> Voltar à página inicial
            </a>

            <div className="sig-in relative z-10 w-full max-w-md bg-white/95 backdrop-blur-xl rounded-3xl shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6)] ring-1 ring-white/40 overflow-hidden" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
                <Logos />
                <div className="px-8 py-8">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#c4703d]/10 text-[#c4703d] text-xs font-medium mb-4">
                        <Satellite className="w-3.5 h-3.5" /> Tech-Gest SIGPIP
                    </div>
                    {user?.mudar_password ? (
                        <>
                            <h1 className="text-[26px] font-extrabold tracking-tight text-stone-900 mb-1">Definir palavra-passe</h1>
                            <p className="text-stone-500 text-sm mb-6">Olá, {user.nome}.</p>
                            <MudarPassword obrigatorio onDone={() => nav(from, { replace: true })} />
                        </>
                    ) : (
                        <form onSubmit={submit}>
                            <h1 className="text-[26px] font-extrabold tracking-tight text-stone-900 mb-1">Aceder à Plataforma</h1>
                            <p className="text-stone-500 text-sm mb-6">Monitoramento de Projectos de Investimento Público</p>
                            <Campo label="Utilizador" icon={User} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus />
                            <Campo label="Palavra-passe" icon={Lock} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
                            {err && <p className="text-sm text-red-600 mt-1">{err}</p>}
                            <button disabled={busy} type="submit" className="sig-btn sig-btn-primary mt-5 w-full py-3 !rounded-full">
                                {busy ? "A entrar…" : "Entrar"}
                            </button>
                            <p className="text-xs text-stone-400 mt-4 text-center">
                                Sem conta? Peça acesso ao administrador da plataforma.
                                <br />
                                Uma iniciativa do MINFIN, MINPLAN e MINTTICS · Powered by GGPEN
                            </p>
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
}
