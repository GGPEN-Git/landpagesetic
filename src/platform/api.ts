// Cliente da API SIGPIP (sessão em cookie httpOnly, mesmo domínio)
import type { StatusKey } from "./config";

export class ApiError extends Error {
    constructor(
        message: string,
        public status: number
    ) {
        super(message);
    }
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
    let r: Response;
    try {
        r = await fetch(`/api${path}`, {
            method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
            credentials: "same-origin",
            headers: opts.body !== undefined ? { "Content-Type": "application/json" } : undefined,
            body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        });
    } catch {
        throw new ApiError("Sem ligação ao servidor da plataforma.", 0);
    }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
        if (r.status === 401 && !path.startsWith("/auth/")) window.dispatchEvent(new Event("sigpip:sessao-expirada"));
        throw new ApiError(data.erro || `Erro ${r.status}`, r.status);
    }
    return data as T;
}

/* ------------------------------------------------------------------ */

export type Papel = "admin" | "editor" | "leitor";

export interface Utilizador {
    id: string;
    username: string;
    nome: string;
    email: string | null;
    instituicao: string | null;
    papel: Papel;
    activo: boolean;
    mudar_password: boolean;
    ultimo_login: string | null;
    criado_em: string;
}

export const PAPEIS: Record<Papel, string> = {
    admin: "Administrador",
    editor: "Editor",
    leitor: "Leitor",
};

export interface Projecto {
    id: string;
    nome: string;
    descricao: string | null;
    classificacao: string | null;
    natureza: string | null;
    provincia: string | null;
    municipio: string | null;
    comuna: string | null;
    abrangencia: string | null;
    estado: StatusKey;
    custo: number | null;
    moeda: string;
    data_inicio: string | null;
    data_fim: string | null;
    extensao_km: number | null;
    empreiteiro: string | null;
    fiscalizacao: string | null;
    relatorio_url: string | null;
    origem: "arcgis" | "cadastro";
    sigpip_id: string | null;
    lon: number;
    lat: number;
    tracado: number[][] | null;
    criado_em: string;
    actualizado_em: string;
    criado_por: string | null;
    actualizado_por: string | null;
}

export type ProjectoInput = Omit<Projecto, "id" | "origem" | "sigpip_id" | "criado_em" | "actualizado_em" | "criado_por" | "actualizado_por">;

export interface Estrada {
    id: string;
    nome: string;
    camadas: string[];
    extra: Record<string, string>;
    imagens: string[];
    projecto_id: string | null;
}

export interface Imagem {
    id: string;
    label: string;
    date: string; // ISO
    url: string;
    project: string | null;
    fornecedor: string | null;
    resolucao_m: number | null;
    note: string | null;
}

export interface RegistoAuditoria {
    id: number;
    em: string;
    username: string | null;
    accao: string;
    entidade: string | null;
    entidade_id: string | null;
    detalhes: Record<string, unknown> | null;
    ip: string | null;
}

/* Cache simples para dados de catálogo (mudam pouco) */
let estradasP: Promise<Estrada[]> | null = null;
let imagensP: Promise<Imagem[]> | null = null;
export const getEstradas = () => (estradasP ??= api<Estrada[]>("/estradas").catch((e) => ((estradasP = null), Promise.reject(e))));
export const getImagens = () => (imagensP ??= api<Imagem[]>("/imagens").catch((e) => ((imagensP = null), Promise.reject(e))));
export const invalidarImagens = () => {
    imagensP = null;
    estradasP = null;
};

export const getProjectos = () => api<Projecto[]>("/projectos");

/** Avisa as páginas abertas de que os projectos mudaram. */
export const notificarProjectos = () => window.dispatchEvent(new Event("sigpip:projectos"));
