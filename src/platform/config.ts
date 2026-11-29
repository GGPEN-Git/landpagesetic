// Configuração central da plataforma Tech-Gest SIGPIP.
// Todos os serviços abaixo são públicos na organização ArcGIS do GGPEN.

export const FS = "https://services-eu1.arcgis.com/7r9gTPdSG9MPi1LZ/arcgis/rest/services";
export const IS = "https://tiledimageservices-eu1.arcgis.com/7r9gTPdSG9MPi1LZ/arcgis/rest/services";

export const SERVICES = {
    pontos: `${FS}/pontos_monitorados_setic/FeatureServer/0`,
    provincias: `${FS}/DPA_Provincia_Oficial/FeatureServer/0`,
    municipios: `${FS}/DPA_Municipio_Oficial/FeatureServer/0`,
    classesCacuaco: `${FS}/ClassesCacuaco_07042015/FeatureServer/0`,
};


/* ------------------------------------------------------------------ */
/* Estados de execução                                                 */
/* ------------------------------------------------------------------ */

export type StatusKey = "EM_CARACTERIZACAO" | "AGUARDA_CONTRATO" | "EM_EXECUCAO" | "CONCLUIDO" | "SUSPENSO" | "OUTRO";

export const STATUS: Record<StatusKey, { label: string; color: string }> = {
    EM_CARACTERIZACAO: { label: "Em Caracterização", color: "#f28c28" },
    AGUARDA_CONTRATO: { label: "Aguarda Contrato", color: "#f7c600" },
    EM_EXECUCAO: { label: "Em Execução", color: "#2f8cff" },
    CONCLUIDO: { label: "Concluído", color: "#27c46b" },
    SUSPENSO: { label: "Suspenso", color: "#e53935" },
    OUTRO: { label: "Outro", color: "#9aa0a6" },
};

export const STATUS_ORDER: StatusKey[] = [
    "EM_CARACTERIZACAO",
    "AGUARDA_CONTRATO",
    "EM_EXECUCAO",
    "CONCLUIDO",
    "SUSPENSO",
    "OUTRO",
];

/** Normaliza os vários formatos encontrados nos serviços (EM-EXECUCAO, EXECUCAO, " ", ...). */
export function normalizeStatus(raw: unknown): StatusKey {
    const s = String(raw ?? "")
        .trim()
        .toUpperCase()
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/[-\s]+/g, "_");
    if (s === "EXECUCAO") return "EM_EXECUCAO";
    if (s === "CARACTERIZACAO") return "EM_CARACTERIZACAO";
    if ((STATUS_ORDER as string[]).includes(s)) return s as StatusKey;
    return "OUTRO";
}

/** Mesma normalização em Arcade, para o renderer do FeatureLayer. */
export const STATUS_ARCADE = `
var s = Upper(Trim(DefaultValue($feature.Estad_Exec, '')));
s = Replace(Replace(s, '-', '_'), ' ', '_');
if (s == 'EXECUCAO') { s = 'EM_EXECUCAO' }
if (s == 'CARACTERIZACAO') { s = 'EM_CARACTERIZACAO' }
if (IndexOf(['EM_CARACTERIZACAO','AGUARDA_CONTRATO','EM_EXECUCAO','CONCLUIDO','SUSPENSO'], s) < 0) { return 'OUTRO' }
return s;
`;

/** Pin do mapa: marcador fino na cor do estado, contorno branco leve e círculo branco ao centro. */
export function pinSvg(color: string, size = 30) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size * 1.3}" viewBox="0 0 24 31">
  <defs><filter id="s" x="-50%" y="-30%" width="200%" height="170%"><feDropShadow dx="0" dy="0.8" stdDeviation="0.7" flood-color="#000" flood-opacity="0.35"/></filter></defs>
  <path d="M12 2.2C8.1 2.2 5 5.3 5 9.2c0 5.4 7 20.2 7 20.2s7-14.8 7-20.2c0-3.9-3.1-7-7-7z" fill="${color}" stroke="#fff" stroke-width="1.3" stroke-linejoin="round" filter="url(#s)"/>
  <circle cx="12" cy="9.3" r="2.9" fill="#fff"/>
</svg>`;
    return `data:image/svg+xml;base64,${btoa(svg)}`;
}

/* ------------------------------------------------------------------ */
/* Classes de construção rodoviária detectadas por satélite            */
/* ------------------------------------------------------------------ */

export const ROAD_CLASSES: { values: string[]; label: string; color: string }[] = [
    { values: ["Base"], label: "Base", color: "#6b7590" },
    { values: ["Concreto", "Cimento"], label: "Concreto", color: "#c9ced6" },
    { values: ["Asfalto", "Pavimento"], label: "Asfalto", color: "#2b2b2b" },
    { values: ["Solo esposto", "Solo Exposto", "Solo exposto"], label: "Solo exposto", color: "#d9b48a" },
    { values: ["Subbase", "Sub-base", "Sub base"], label: "Subbase", color: "#b3a593" },
];

/* ------------------------------------------------------------------ */
/* Imagens de satélite (Image Services do GGPEN)                       */
/* ------------------------------------------------------------------ */

export interface ImageSource {
    id: string;
    label: string;
    /** Data de aquisição, ISO (yyyy-mm-dd). */
    date: string;
    url: string;
    project: string | null;
    note?: string | null;
    fornecedor?: string | null;
    resolucao_m?: number | null;
}

// A lista de imagens está na base de dados (tabela imagens, API /api/imagens).

/* ------------------------------------------------------------------ */
/* Projectos rodoviários monitorizados                                 */
/* ------------------------------------------------------------------ */

export interface RoadProject {
    id: string;
    name: string;
    /** Camadas vectoriais do projecto (a primeira dá os atributos). */
    layers: string[];
    /** Ids das imagens associadas (para além do Esri Wayback). */
    images?: string[];
    /** Atributos conhecidos que não constam do serviço. */
    extra?: Record<string, string>;
}

// A lista de estradas está na base de dados (tabela estradas, API /api/estradas).

/* ------------------------------------------------------------------ */
/* Rótulos amigáveis para atributos dos serviços                       */
/* ------------------------------------------------------------------ */

/** [rótulo, campos possíveis] — o primeiro campo preenchido é mostrado. */
export const ATTR_LABELS: [string, string[]][] = [
    ["Província", ["Nome_Prov", "Provincia"]],
    ["Município", ["Nome_Munic", "Municipio"]],
    ["Comuna", ["Nom_Comun", "Nome_Comun", "Comuna"]],
    ["Estado da Obra", ["Estad_Exec"]],
    ["Troço", ["Nome", "Name"]],
    ["Comprimento", ["Comprim_m", "Comprim_Km", "Cumpri_Km", "Compri", "Comprimento"]],
    ["Custo Reportado", ["Custo_Rept", "Cust_Rept"]],
    ["Custo Real", ["Cust_Real", "Cust_Med", "Cust_Medio"]],
    ["Custo Total", ["Cust_Total"]],
    ["Data de Início", ["Data_Inic"]],
    ["Data de Fim", ["Data_Fim"]],
    ["Relatório", ["Relatorio", "Rel_Fiscal"]],
];

/** Módulos que podem ser ligados/desligados sem apagar código. */
export const MODULOS = {
    /** Repositório de Imagens: desactivado. As imagens GGPEN continuam a ser usadas na Análise de Mudanças. */
    repositorio: false,
};
