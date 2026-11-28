import { geodeticAreaExecute, geodeticAreaIsLoaded, geodeticAreaLoad } from "@arcgis/core/geometry/operators/geodeticAreaOperator";
import { geodeticLengthExecute, geodeticLengthIsLoaded, geodeticLengthLoad } from "@arcgis/core/geometry/operators/geodeticLengthOperator";

export async function loadMeasure() {
    if (!geodeticAreaIsLoaded()) await geodeticAreaLoad();
    if (!geodeticLengthIsLoaded()) await geodeticLengthLoad();
}

/** Área (m²) e comprimento/perímetro (m) geodésicos. */
export async function measureGeometry(g: __esri.Geometry) {
    await loadMeasure();
    const area = g.type === "polygon" ? Math.abs(geodeticAreaExecute(g as __esri.Polygon)) : 0;
    const length = g.type === "polygon" || g.type === "polyline" ? geodeticLengthExecute(g as __esri.Polyline) : 0;
    return { area, length };
}

export function fmtArea(m2: number) {
    if (m2 >= 1e6) return `${(m2 / 1e6).toLocaleString("pt-PT", { maximumFractionDigits: 3 })} km²`;
    if (m2 >= 1e4) return `${(m2 / 1e4).toLocaleString("pt-PT", { maximumFractionDigits: 2 })} ha`;
    return `${m2.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} m²`;
}

export function fmtLength(m: number) {
    if (m >= 1000) return `${(m / 1000).toLocaleString("pt-PT", { maximumFractionDigits: 3 })} km`;
    return `${m.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} m`;
}
