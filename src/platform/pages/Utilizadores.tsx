import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { UserPlus, KeyRound, Copy, X, ShieldCheck, History, Users } from "lucide-react";
import { api, PAPEIS, type Papel, type RegistoAuditoria, type Utilizador } from "../api";
import { useAuth } from "../AuthContext";

/** Palavra-passe temporária forte (o utilizador muda-a no 1.º login). */
function gerarPassword() {
    const a = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    const b = new Uint32Array(14);
    crypto.getRandomValues(b);
    return Array.from(b, (n) => a[n % a.length]).join("") + "7";
}

const dt = (s: string | null) => (s ? new Date(s).toLocaleString("pt-PT", { dateStyle: "short", timeStyle: "short" }) : "—");

const ACCOES: Record<string, string> = {
    login: "Entrou",
    logout: "Saiu",
    login_falhado: "Tentativa de login falhada",
    criar: "Criou",
    editar: "Editou",
    eliminar: "Eliminou",
    mudar_password: "Alterou a palavra-passe",
    redefinir_password: "Redefiniu a palavra-passe",
};

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
    return (
        <div className="fixed inset-0 z-50 bg-[#0f0f1a]/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
            <div className="sig-in w-full max-w-lg bg-white rounded-3xl shadow-2xl p-8 relative" onClick={(e) => e.stopPropagation()}>
                <button className="absolute top-4 right-4 text-stone-400 hover:text-stone-700" onClick={onClose} aria-label="Fechar">
                    <X className="w-5 h-5" />
                </button>
                <h2 className="text-xl font-semibold text-stone-900 mb-5">{title}</h2>
                {children}
            </div>
        </div>
    );
}

const inp = "w-full border border-stone-300 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-[#3b3a95]";

function PasswordMostrada({ password }: { password: string }) {
    return (
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 text-sm">
            <p className="text-emerald-900 mb-2">Palavra-passe temporária (comunique-a ao utilizador por canal seguro; será pedida uma nova no 1.º acesso):</p>
            <div className="flex items-center gap-2">
                <code className="flex-1 bg-white border border-emerald-200 rounded px-3 py-2 font-mono text-base">{password}</code>
                <button onClick={() => navigator.clipboard?.writeText(password)} className="p-2 rounded hover:bg-emerald-100" title="Copiar">
                    <Copy className="w-4 h-4" />
                </button>
            </div>
        </div>
    );
}

function NovoUtilizador({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
    const [f, setF] = useState({ username: "", nome: "", email: "", instituicao: "", papel: "leitor" as Papel });
    const [password] = useState(gerarPassword);
    const [err, setErr] = useState("");
    const [criado, setCriado] = useState(false);

    async function submit(e: React.FormEvent) {
        e.preventDefault();
        setErr("");
        try {
            await api("/utilizadores", { body: { ...f, password } });
            setCriado(true);
            onCreated();
        } catch (e) {
            setErr((e as Error).message);
        }
    }

    return (
        <Modal title="Novo utilizador" onClose={onClose}>
            {criado ? (
                <>
                    <p className="mb-3 text-stone-700">
                        Utilizador <b>{f.username}</b> criado com o papel <b>{PAPEIS[f.papel]}</b>.
                    </p>
                    <PasswordMostrada password={password} />
                    <button onClick={onClose} className="mt-5 w-full bg-[#3b3a95] text-white rounded-lg py-2.5">
                        Fechar
                    </button>
                </>
            ) : (
                <form onSubmit={submit} className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                        <label className="block text-sm">
                            Utilizador *
                            <input className={inp} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} placeholder="ex.: joao.silva" required />
                        </label>
                        <label className="block text-sm">
                            Papel
                            <select className={inp} value={f.papel} onChange={(e) => setF({ ...f, papel: e.target.value as Papel })}>
                                {Object.entries(PAPEIS).map(([k, v]) => (
                                    <option key={k} value={k}>
                                        {v}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>
                    <label className="block text-sm">
                        Nome completo *
                        <input className={inp} value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} required />
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="block text-sm">
                            Email
                            <input className={inp} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
                        </label>
                        <label className="block text-sm">
                            Instituição
                            <input className={inp} value={f.instituicao} onChange={(e) => setF({ ...f, instituicao: e.target.value })} placeholder="DNIP, DNOE, SETIC-FP…" />
                        </label>
                    </div>
                    <p className="text-xs text-stone-500">
                        <b>Leitor</b>: consulta. <b>Editor</b>: cadastra e edita projectos e imagens. <b>Administrador</b>: tudo, incluindo utilizadores.
                    </p>
                    {err && <p className="text-sm text-red-600">{err}</p>}
                    <button className="sig-btn sig-btn-indigo w-full py-2.5">Criar utilizador</button>
                </form>
            )}
        </Modal>
    );
}

export default function UtilizadoresPage() {
    const { pode } = useAuth();
    if (!pode("admin")) return <Navigate to="/app" replace />;
    return <Administracao />;
}

function Administracao() {
    const { user: eu } = useAuth();
    const [tab, setTab] = useState<"users" | "audit">("users");
    const [lista, setLista] = useState<Utilizador[]>([]);
    const [audit, setAudit] = useState<RegistoAuditoria[]>([]);
    const [novo, setNovo] = useState(false);
    const [reset, setReset] = useState<{ u: Utilizador; password: string; feito: boolean } | null>(null);
    const [err, setErr] = useState("");

    const carregar = () =>
        api<Utilizador[]>("/utilizadores")
            .then(setLista)
            .catch((e) => setErr(e.message));
    useEffect(() => {
        carregar();
    }, []);
    useEffect(() => {
        if (tab === "audit") api<RegistoAuditoria[]>("/auditoria?limite=300").then(setAudit).catch((e) => setErr(e.message));
    }, [tab]);

    async function patch(u: Utilizador, body: Record<string, unknown>) {
        setErr("");
        try {
            await api(`/utilizadores/${u.id}`, { method: "PATCH", body });
            carregar();
        } catch (e) {
            setErr((e as Error).message);
        }
    }

    async function confirmarReset() {
        if (!reset) return;
        try {
            await api(`/utilizadores/${reset.u.id}/password`, { body: { password: reset.password } });
            setReset({ ...reset, feito: true });
        } catch (e) {
            setErr((e as Error).message);
            setReset(null);
        }
    }

    return (
        <div className="sig-page absolute inset-0 overflow-y-auto sig-scroll">
            <div className="max-w-6xl mx-auto px-8 py-8">
                <div className="flex items-center justify-between mb-6">
                    <h2 className="flex items-center gap-3">
                        <span className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#5654c9] to-[#3b3a95] text-white flex items-center justify-center shadow-lg">
                            <ShieldCheck className="w-6 h-6" />
                        </span>
                        <span className="sig-page-title">Administração</span>
                    </h2>
                    {tab === "users" && (
                        <button onClick={() => setNovo(true)} className="sig-btn sig-btn-indigo px-4 py-2.5">
                            <UserPlus className="w-4 h-4" /> Novo utilizador
                        </button>
                    )}
                </div>
                <div className="flex gap-2 mb-5 border-b border-stone-300">
                    {[
                        ["users", "Utilizadores", Users],
                        ["audit", "Auditoria", History],
                    ].map(([k, l, I]) => {
                        const Icon = I as typeof Users;
                        return (
                            <button
                                key={k as string}
                                onClick={() => setTab(k as "users" | "audit")}
                                className={`flex items-center gap-2 px-4 py-2.5 -mb-px border-b-2 ${tab === k ? "border-[#3b3a95] text-[#2f2e7a] font-semibold" : "border-transparent text-stone-500"}`}
                            >
                                <Icon className="w-4 h-4" /> {l as string}
                            </button>
                        );
                    })}
                </div>
                {err && <p className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">{err}</p>}

                {tab === "users" ? (
                    <div className="sig-card sig-in overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="bg-stone-50/80 text-stone-500 text-left text-[11px] uppercase tracking-wider">
                                <tr>
                                    <th className="px-4 py-3">Nome</th>
                                    <th className="px-4 py-3">Utilizador</th>
                                    <th className="px-4 py-3">Instituição</th>
                                    <th className="px-4 py-3">Papel</th>
                                    <th className="px-4 py-3">Último acesso</th>
                                    <th className="px-4 py-3">Estado</th>
                                    <th className="px-4 py-3"></th>
                                </tr>
                            </thead>
                            <tbody>
                                {lista.map((u) => {
                                    const self = u.id === eu?.id;
                                    return (
                                        <tr key={u.id} className={`border-t border-stone-100 ${u.activo ? "" : "opacity-50"}`}>
                                            <td className="px-4 py-3 font-medium text-stone-900">
                                                {u.nome} {self && <span className="text-xs text-stone-400">(você)</span>}
                                                {u.email && <div className="text-xs text-stone-400">{u.email}</div>}
                                            </td>
                                            <td className="px-4 py-3 font-mono text-stone-600">{u.username}</td>
                                            <td className="px-4 py-3 text-stone-600">{u.instituicao || "—"}</td>
                                            <td className="px-4 py-3">
                                                <select
                                                    className="border border-stone-300 rounded px-2 py-1 disabled:bg-stone-50"
                                                    value={u.papel}
                                                    disabled={self}
                                                    onChange={(e) => patch(u, { papel: e.target.value })}
                                                >
                                                    {Object.entries(PAPEIS).map(([k, v]) => (
                                                        <option key={k} value={k}>
                                                            {v}
                                                        </option>
                                                    ))}
                                                </select>
                                            </td>
                                            <td className="px-4 py-3 text-stone-600">{dt(u.ultimo_login)}</td>
                                            <td className="px-4 py-3">
                                                <label className="inline-flex items-center gap-2 cursor-pointer">
                                                    <input type="checkbox" checked={u.activo} disabled={self} onChange={(e) => patch(u, { activo: e.target.checked })} />
                                                    {u.activo ? "Activo" : "Desactivado"}
                                                </label>
                                                {u.mudar_password && <div className="text-xs text-amber-700">aguarda nova palavra-passe</div>}
                                            </td>
                                            <td className="px-4 py-3 text-right whitespace-nowrap">
                                                <button
                                                    onClick={() => setReset({ u, password: gerarPassword(), feito: false })}
                                                    className="inline-flex items-center gap-1 text-[#3b3a95] hover:underline"
                                                    title="Redefinir palavra-passe e desbloquear"
                                                >
                                                    <KeyRound className="w-4 h-4" /> Redefinir
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <div className="sig-card sig-in overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="bg-stone-50/80 text-stone-500 text-left text-[11px] uppercase tracking-wider">
                                <tr>
                                    <th className="px-4 py-3">Data</th>
                                    <th className="px-4 py-3">Utilizador</th>
                                    <th className="px-4 py-3">Acção</th>
                                    <th className="px-4 py-3">Objecto</th>
                                    <th className="px-4 py-3">IP</th>
                                </tr>
                            </thead>
                            <tbody>
                                {audit.map((a) => (
                                    <tr key={a.id} className={`border-t border-stone-100 ${a.accao === "login_falhado" ? "bg-red-50/60" : ""}`}>
                                        <td className="px-4 py-2.5 text-stone-600 whitespace-nowrap">{dt(a.em)}</td>
                                        <td className="px-4 py-2.5 font-mono">{a.username || "—"}</td>
                                        <td className="px-4 py-2.5">{ACCOES[a.accao] ?? a.accao}</td>
                                        <td className="px-4 py-2.5 text-stone-600">
                                            {a.entidade}
                                            {a.detalhes && "nome" in a.detalhes ? `: ${String(a.detalhes.nome)}` : ""}
                                            {a.detalhes && "username" in a.detalhes && a.entidade === "utilizador" ? `: ${String(a.detalhes.username)}` : ""}
                                        </td>
                                        <td className="px-4 py-2.5 text-stone-400 font-mono">{a.ip || "—"}</td>
                                    </tr>
                                ))}
                                {!audit.length && (
                                    <tr>
                                        <td colSpan={5} className="px-4 py-6 text-center text-stone-400">
                                            Sem registos.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {novo && <NovoUtilizador onClose={() => setNovo(false)} onCreated={carregar} />}
            {reset && (
                <Modal title={`Redefinir palavra-passe — ${reset.u.nome}`} onClose={() => setReset(null)}>
                    {reset.feito ? (
                        <>
                            <PasswordMostrada password={reset.password} />
                            <p className="text-xs text-stone-500 mt-3">As sessões abertas deste utilizador foram terminadas.</p>
                        </>
                    ) : (
                        <>
                            <p className="text-stone-700 mb-5">
                                Será gerada uma palavra-passe temporária, a conta é desbloqueada e todas as sessões de <b>{reset.u.username}</b> são terminadas.
                            </p>
                            <button onClick={confirmarReset} className="sig-btn sig-btn-indigo w-full py-2.5">
                                Confirmar
                            </button>
                        </>
                    )}
                </Modal>
            )}
        </div>
    );
}
