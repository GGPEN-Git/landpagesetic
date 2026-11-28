import FeatureLayer from "@arcgis/core/layers/FeatureLayer";
import ImageryTileLayer from "@arcgis/core/layers/ImageryTileLayer";
import * as rasterFunctionUtils from "@arcgis/core/layers/support/rasterFunctionUtils";
import WebTileLayer from "@arcgis/core/layers/WebTileLayer";
import { ROAD_CLASSES, type ImageSource } from "./config";
import type { WaybackRelease } from "./lib";

/** Renderer por classe de construção (Base, Asfalto, Solo exposto, ...). */
export function classRenderer(field = "Class_name", opacity = 0.85) {
    const infos = ROAD_CLASSES.flatMap((c) =>
        c.values.map((v) => ({
            value: v,
            label: c.label,
            symbol: {
                type: "simple-fill",
                color: hexToRgba(c.color, opacity),
                outline: { color: [20, 20, 20, 0.8], width: 0.5 },
            },
        }))
    );
    return {
        type: "unique-value",
        field,
        uniqueValueInfos: infos,
        defaultSymbol: { type: "simple-fill", color: [76, 129, 205, 0.7], outline: { color: [0, 0, 0, 0.8], width: 0.5 } },
        defaultLabel: "Outra",
    } as unknown as __esri.UniqueValueRendererProperties;
}

export function hexToRgba(hex: string, a = 1): number[] {
    const n = parseInt(hex.replace("#", ""), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
}

/** Cria a camada vectorial de um projecto, com simbologia adequada ao tipo de geometria. */
export async function createRoadLayer(url: string, title: string) {
    // refreshInterval: relê o serviço ArcGIS a cada 2 min (actualizações visíveis sem recarregar)
    const layer = new FeatureLayer({ url, title, outFields: ["*"], refreshInterval: 2 });
    await layer.load();
    const hasClass = layer.fields.some((f) => f.name === "Class_name");
    if (layer.geometryType === "polyline") {
        layer.renderer = {
            type: "simple",
            symbol: { type: "simple-line", color: [255, 140, 0, 1], width: 3.5 },
        } as unknown as __esri.SimpleRenderer;
    } else if (hasClass) {
        layer.renderer = classRenderer() as unknown as __esri.Renderer;
    } else {
        layer.renderer = {
            type: "simple",
            symbol: { type: "simple-fill", color: [0, 0, 0, 0], outline: { color: [0, 255, 255, 1], width: 2 } },
        } as unknown as __esri.SimpleRenderer;
    }
    return layer;
}

/* ------------------------------------------------------------------ */
/* Fontes de imagem para o swipe                                       */
/* ------------------------------------------------------------------ */

export interface ImageOption {
    key: string; // "img:<id>" ou "wb:<num>"
    kind: "img" | "wb";
    label: string;
    /** Data de aquisição conhecida (ISO), se houver. */
    date: string | null;
    /** Data da versão Wayback (ISO). */
    release?: string;
    source?: string;
    resolution?: number | null;
    wb?: WaybackRelease;
    /** URL do ImageServer (imagens GGPEN). */
    url?: string;
}

const layerCache = new Map<string, __esri.Layer>();

export function layerFor(opt: ImageOption): __esri.Layer {
    if (layerCache.has(opt.key)) return layerCache.get(opt.key)!;
    let layer: __esri.Layer;
    if (opt.kind === "img") {
        // minScale/maxScale = 0: as imagens GGPEN são publicadas só para zoom muito próximo (~1:5 000);
        // assim continuam visíveis ao afastar (o ArcGIS reamostra o nível mais grosseiro).
        layer = new ImageryTileLayer({
            url: opt.url!,
            title: `${opt.label} ${opt.date}`,
            minScale: 0,
            maxScale: 0,
        });
    } else {
        layer = new WebTileLayer({
            urlTemplate: opt.wb!.url,
            title: `Histórico de satélite ${opt.wb!.date}`,
            copyright: "Esri, Vantor, Earthstar Geographics",
        });
    }
    layerCache.set(opt.key, layer);
    return layer;
}

// Os serviços GGPEN não definem "sem dados": a margem fora da área fotografada vem a preto (0,0,0).
// A máscara torna transparentes os píxeis com as 3 bandas a 0, deixando ver o mapa de fundo.
// (um objecto novo por camada: a mesma função raster não deve ser partilhada entre camadas)
const mascara = () => rasterFunctionUtils.mask({ noDataValues: [[0], [0], [0]], noDataInterpretation: "match-all" });

/**
 * Liga a máscara de "sem dados" só dentro das escalas publicadas da imagem. Mais afastado, o ArcGIS
 * reamostra o nível mais grosseiro, e com uma função raster activa a imagem deixava de aparecer.
 */
export function ajustarMascara(layer: __esri.Layer, escala: number) {
    if (layer.type !== "imagery-tile" || !layer.loaded) return;
    const l = layer as ImageryTileLayer;
    const lods = l.tileInfo?.lods ?? [];
    const maisGrosseira = lods.length ? Math.max(...lods.map((x) => x.scale)) : Infinity;
    const querMascara = escala <= maisGrosseira * 1.02;
    if (querMascara && !l.rasterFunction) l.rasterFunction = mascara();
    else if (!querMascara && l.rasterFunction) l.rasterFunction = null;
}

export function imageOptionsForProject(images: ImageSource[], imageIds: string[] = []): ImageOption[] {
    return images.filter((i) => imageIds.includes(i.id))
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((i) => ({
            key: `img:${i.id}`,
            kind: "img" as const,
            label: i.label,
            date: i.date,
            url: i.url,
            source: i.fornecedor || "SETIC-FP",
        }));
}
