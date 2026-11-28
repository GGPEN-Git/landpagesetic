import { useEffect, useRef, useState } from "react";
import EsriMap from "@arcgis/core/Map";
import MapView from "@arcgis/core/views/MapView";
import Extent from "@arcgis/core/geometry/Extent";
import esriConfig from "@arcgis/core/config";

esriConfig.log.level = "error";

/** Extensão de Angola (inclui Cabinda). */
export const ANGOLA_EXTENT = new Extent({
    xmin: 11.4,
    ymin: -18.1,
    xmax: 24.2,
    ymax: -4.3,
    spatialReference: { wkid: 4326 },
});

interface Options {
    basemap?: string;
    extent?: __esri.Extent;
    /** Posição dos controlos de zoom ("top-left" por omissão). */
    zoomPosition?: string;
    popupDock?: boolean;
}

/**
 * Cria um Map + MapView ligado a um div. Devolve a view quando estiver pronta.
 * A view é destruída quando o componente desmonta.
 */
export function useMapView(opts: Options = {}) {
    const ref = useRef<HTMLDivElement>(null);
    const [view, setView] = useState<MapView | null>(null);

    useEffect(() => {
        if (!ref.current) return;
        const map = new EsriMap({ basemap: opts.basemap ?? "satellite" });
        const v = new MapView({
            container: ref.current,
            map,
            extent: opts.extent ?? ANGOLA_EXTENT,
            constraints: { snapToZoom: false, minZoom: 3 },
            ui: { components: [] },
            popup: opts.popupDock
                ? {
                      dockEnabled: true,
                      dockOptions: { buttonEnabled: false, breakpoint: false, position: "top-right" },
                  }
                : undefined,
        });
        let alive = true;
        v.when(() => alive && setView(v));
        return () => {
            alive = false;
            setView(null);
            v.destroy();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return { ref, view };
}
