import React, { useEffect, useState } from "react";
import { Plus, Minus, House, WifiOff, RotateCw } from "lucide-react";
import type MapView from "@arcgis/core/views/MapView";

/** Avisa quando uma camada não carrega (ex.: falha de rede) e permite recarregar. */
function LayerErrorBanner({ view }: { view: MapView | null }) {
    const [failed, setFailed] = useState<string[]>([]);
    useEffect(() => {
        if (!view) return;
        const h = view.on("layerview-create-error", (e: { layer: { title?: string | null } }) =>
            setFailed((f) => [...new Set([...f, e.layer.title || "camada"])])
        );
        return () => h.remove();
    }, [view]);
    if (!failed.length) return null;
    return (
        <div className="sig-in fixed top-[66px] left-1/2 -translate-x-1/2 z-50 bg-[#7a1d1d]/90 backdrop-blur-md border border-red-300/20 text-white text-sm rounded-2xl shadow-2xl px-4 py-2.5 flex items-center gap-3 max-w-[90vw]">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
                Não foi possível carregar: {failed.slice(0, 3).join(", ")}
                {failed.length > 3 ? "…" : ""}. Verifique a ligação à internet.
            </span>
            <button onClick={() => window.location.reload()} className="flex items-center gap-1 bg-white/15 hover:bg-white/25 rounded-lg px-2.5 py-1 shrink-0 font-medium">
                <RotateCw className="w-3.5 h-3.5" /> Tentar novamente
            </button>
        </div>
    );
}

/** Botões de zoom / início no canto superior esquerdo, como na plataforma original. */
export function MapControls({
    view,
    home,
    light,
    children,
    className = "top-5 left-5",
}: {
    view: MapView | null;
    home?: __esri.Extent | __esri.Geometry | null;
    light?: boolean;
    children?: React.ReactNode;
    className?: string;
}) {
    const cls = `sig-mapbtn ${light ? "light" : ""}`;
    return (
        <>
            <LayerErrorBanner view={view} />
            <div className={`absolute ${className} z-10 flex flex-col gap-2`}>
                <div className="sig-btngroup flex flex-col">
                    <button className={cls} title="Aproximar" onClick={() => view?.goTo({ zoom: view.zoom + 1 })}>
                        <Plus className="w-5 h-5" />
                    </button>
                    <button className={cls} title="Afastar" onClick={() => view?.goTo({ zoom: view.zoom - 1 })}>
                        <Minus className="w-5 h-5" />
                    </button>
                </div>
                {home && (
                    <button className={`${cls} rounded-xl shadow-lg`} title="Vista inicial" onClick={() => view?.goTo(home)}>
                        <House className="w-5 h-5" />
                    </button>
                )}
                {children}
            </div>
        </>
    );
}
