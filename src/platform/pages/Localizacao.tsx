import { useEffect, useRef, useState } from "react";
import { Spline, Trash2, Compass as CompassIcon, Copy } from "lucide-react";
import Search from "@arcgis/core/widgets/Search";
import Sketch from "@arcgis/core/widgets/Sketch";
import CoordinateConversion from "@arcgis/core/widgets/CoordinateConversion";
import FeatureLayer from "@arcgis/core/layers/FeatureLayer";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer";
import Graphic from "@arcgis/core/Graphic";
import Point from "@arcgis/core/geometry/Point";
import Polyline from "@arcgis/core/geometry/Polyline";
import Polygon from "@arcgis/core/geometry/Polygon";
import { SERVICES, STATUS, STATUS_ARCADE, STATUS_ORDER } from "../config";
import { ANGOLA_EXTENT, useMapView } from "../useMapView";
import { MapControls } from "../MapControls";
import { fmtArea, fmtLength, measureGeometry } from "../measure";
import { getProjectos } from "../api";

type Pair = { lat: string; lon: string };

const parseCoord = (s: string) => Number(s.trim().replace(",", "."));

export default function Localizacao() {
    const { ref, view } = useMapView();
    const [pairs, setPairs] = useState<Pair[]>([{ lat: "", lon: "" }]);
    const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
    const [sketchOn, setSketchOn] = useState(false);
    const [drawnInfo, setDrawnInfo] = useState<string>("");
    const gl = useRef<GraphicsLayer | null>(null);
    const sketchLayer = useRef<GraphicsLayer | null>(null);
    const sketchRef = useRef<Sketch | null>(null);

    useEffect(() => {
        if (!view) return;
        const provincias = new FeatureLayer({
            url: SERVICES.provincias,
            popupEnabled: false,
            renderer: {
                type: "simple",
                symbol: { type: "simple-fill", color: [0, 0, 0, 0], outline: { color: [255, 230, 0, 0.95], width: 1.2 } },
            } as __esri.SimpleRendererProperties,
            labelingInfo: [
                {
                    labelExpressionInfo: { expression: "$feature.Nome_Prov" },
                    symbol: { type: "text", color: "white", haloColor: [0, 0, 0, 0.7], haloSize: 1, font: { size: 11, weight: "bold" } },
                } as __esri.LabelClassProperties,
            ],
        });
        const pontos = new FeatureLayer({
            url: SERVICES.pontos,
            outFields: ["*"],
            refreshInterval: 2,
            renderer: {
                type: "unique-value",
                valueExpression: STATUS_ARCADE,
                uniqueValueInfos: STATUS_ORDER.map((k) => ({
                    value: k,
                    label: STATUS[k].label,
                    symbol: { type: "simple-marker", size: 7, color: STATUS[k].color, outline: { color: "#111", width: 1 } },
                })),
            } as unknown as __esri.UniqueValueRendererProperties,
            popupTemplate: { title: "{Classifica}", content: "{Provincia} · {Municipio}<br/>{Descricao}" },
        });
        const g = new GraphicsLayer({ title: "Perímetro" });
        const sk = new GraphicsLayer({ title: "Desenhos" });
        // projectos cadastrados na plataforma (BD)
        const cadastros = new GraphicsLayer({ title: "Projectos cadastrados" });
        getProjectos()
            .then((ps) =>
                cadastros.addMany(
                    ps.map(
                        (p) =>
                            new Graphic({
                                geometry: new Point({ longitude: p.lon, latitude: p.lat }),
                                symbol: { type: "simple-marker", size: 8, color: STATUS[p.estado].color, outline: { color: "#fff", width: 1.5 } } as __esri.SimpleMarkerSymbolProperties,
                                popupTemplate: { title: p.nome, content: `${p.provincia ?? ""} · ${p.municipio ?? ""} — cadastrado na plataforma` },
                            })
                    )
                )
            )
            .catch(() => undefined);
        view.map!.addMany([provincias, pontos, cadastros, sk, g]);
        gl.current = g;
        sketchLayer.current = sk;

        const search = new Search({ view, popupEnabled: true, includeDefaultSources: true });
        search.allPlaceholder = "Encontrar endereço ou lugar";
        search.when(() => {
            search.allPlaceholder = "Encontrar endereço ou lugar";
            const src = search.sources.getItemAt(0) as __esri.LocatorSearchSource | undefined;
            if (src) {
                src.placeholder = "Encontrar endereço ou lugar";
                src.countryCode = "AO";
            }
        });
        view.ui.add(search, "top-right");

        const cc = new CoordinateConversion({ view });
        view.ui.add(cc, "bottom-right");

        return () => {
            search.destroy();
            cc.destroy();
        };
    }, [view]);

    useEffect(() => {
        if (!view || !sketchLayer.current) return;
        if (sketchOn) {
            const s = new Sketch({ view, layer: sketchLayer.current, creationMode: "update" });
            s.on("create", async (e: { state: string; graphic: __esri.Graphic }) => {
                if (e.state === "complete" && e.graphic.geometry) {
                    const { area, length } = await measureGeometry(e.graphic.geometry);
                    setDrawnInfo(
                        e.graphic.geometry.type === "polygon"
                            ? `Área: ${fmtArea(area)} · Perímetro: ${fmtLength(length)}`
                            : e.graphic.geometry.type === "polyline"
                              ? `Comprimento: ${fmtLength(length)}`
                              : ""
                    );
                }
            });
            view.ui.add(s, "top-left");
            sketchRef.current = s;
        } else if (sketchRef.current) {
            view.ui.remove(sketchRef.current);
            sketchRef.current.destroy();
            sketchRef.current = null;
        }
    }, [sketchOn, view]);

    useEffect(() => {
        if (view) view.ui.padding = { top: 15, left: sketchOn ? 80 : 15, right: 15, bottom: 15 };
    }, [view, sketchOn]);

    async function marcar() {
        setMsg(null);
        const pts: number[][] = [];
        for (const [i, p] of pairs.entries()) {
            const lat = parseCoord(p.lat);
            const lon = parseCoord(p.lon);
            if (!isFinite(lat) || !isFinite(lon) || p.lat.trim() === "" || p.lon.trim() === "") {
                setMsg({ type: "err", text: `Coordenada ${i + 1} incompleta ou inválida.` });
                return;
            }
            if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
                setMsg({ type: "err", text: `Coordenada ${i + 1} fora dos limites (lat ±90, lon ±180).` });
                return;
            }
            pts.push([lon, lat]);
        }
        const g = gl.current!;
        g.removeAll();
        pts.forEach(([lon, lat], i) =>
            g.add(
                new Graphic({
                    geometry: new Point({ longitude: lon, latitude: lat }),
                    symbol: { type: "simple-marker", color: "#f28c28", size: 10, outline: { color: "#fff", width: 1.5 } } as __esri.SimpleMarkerSymbolProperties,
                    attributes: { n: i + 1 },
                    popupTemplate: { title: `Ponto ${i + 1}`, content: `Lat ${pts[i][1]} · Lon ${pts[i][0]}` },
                })
            )
        );
        let geom: __esri.Geometry;
        if (pts.length >= 3) {
            geom = new Polygon({ rings: [[...pts, pts[0]]], spatialReference: { wkid: 4326 } });
            g.add(
                new Graphic({
                    geometry: geom,
                    symbol: { type: "simple-fill", color: [242, 140, 40, 0.18], outline: { color: "#f28c28", width: 2.5 } } as __esri.SimpleFillSymbolProperties,
                })
            );
        } else if (pts.length === 2) {
            geom = new Polyline({ paths: [pts], spatialReference: { wkid: 4326 } });
            g.add(new Graphic({ geometry: geom, symbol: { type: "simple-line", color: "#f28c28", width: 3 } as __esri.SimpleLineSymbolProperties }));
        } else {
            geom = new Point({ longitude: pts[0][0], latitude: pts[0][1] });
        }
        if (pts.length === 1) await view?.goTo({ target: geom, zoom: 16 });
        else await view?.goTo(geom.extent!.clone().expand(1.6));
        const { area, length } = await measureGeometry(geom);
        setMsg({
            type: "ok",
            text:
                pts.length >= 3
                    ? `Perímetro marcado. Área: ${fmtArea(area)} · Perímetro: ${fmtLength(length)}`
                    : pts.length === 2
                      ? `Distância entre os pontos: ${fmtLength(length)}`
                      : "Ponto marcado no mapa.",
        });
    }

    return (
        <div className="absolute inset-0">
            <div ref={ref} className="absolute inset-0" />
            <MapControls view={view} home={ANGOLA_EXTENT} light className="top-5 left-5">
                <button className="sig-mapbtn light shadow-lg rounded-xl" title="Orientar a norte" onClick={() => view && (view.rotation = 0)}>
                    <CompassIcon className="w-5 h-5" />
                </button>
                <button
                    className={`sig-mapbtn shadow-lg rounded-xl ${sketchOn ? "active" : "light"}`}
                    title="Desenhar / medir no mapa"
                    onClick={() => setSketchOn((s) => !s)}
                >
                    <Spline className="w-5 h-5" />
                </button>
            </MapControls>

            {/* Painel de coordenadas */}
            <div className="sig-glass sig-in absolute right-5 top-[80px] z-10 w-[320px] p-5">
                <div className="flex items-start justify-between mb-4">
                <div>
                    <div className="sig-eyebrow">Localização</div>
                    <h3 className="text-[17px] font-bold">Coordenadas Geográficas</h3>
                </div>
                <div className="flex gap-1.5">
                    <button
                        className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/15 text-white text-lg leading-none disabled:opacity-30"
                        onClick={() => setPairs((p) => p.slice(0, -1))}
                        disabled={pairs.length <= 1}
                        title="Remover coordenada"
                    >
                        -
                    </button>
                    <button
                        className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/15 text-white text-lg leading-none"
                        onClick={() => setPairs((p) => [...p, { lat: "", lon: "" }])}
                        title="Adicionar coordenada"
                    >
                        +
                    </button>
                </div>
                </div>
                <div className="max-h-[300px] overflow-y-auto sig-scroll space-y-3 pr-1">
                    {pairs.map((p, i) => (
                        <div key={i} className="grid grid-cols-2 gap-2">
                            <input
                                className="sig-input"
                                placeholder={`Latitude ${i + 1}`}
                                value={p.lat}
                                inputMode="decimal"
                                onChange={(e) => setPairs((all) => all.map((x, j) => (j === i ? { ...x, lat: e.target.value } : x)))}
                            />
                            <input
                                className="sig-input"
                                placeholder={`Longitude ${i + 1}`}
                                value={p.lon}
                                inputMode="decimal"
                                onChange={(e) => setPairs((all) => all.map((x, j) => (j === i ? { ...x, lon: e.target.value } : x)))}
                            />
                        </div>
                    ))}
                </div>
                <button onClick={marcar} className="sig-btn sig-btn-primary mt-5 w-full py-3 text-[15px]">
                    Marcar perímetro
                </button>
                <div className="flex gap-2 mt-2">
                    <button
                        className="sig-btn sig-btn-ghost flex-1 text-xs py-1.5"
                        onClick={() => {
                            gl.current?.removeAll();
                            setMsg(null);
                        }}
                    >
                        <Trash2 className="w-3.5 h-3.5" /> Limpar
                    </button>
                    <button
                        className="sig-btn sig-btn-ghost flex-1 text-xs py-1.5"
                        onClick={() => navigator.clipboard?.writeText(pairs.map((p) => `${p.lat};${p.lon}`).join("\n"))}
                    >
                        <Copy className="w-3.5 h-3.5" /> Copiar
                    </button>
                </div>
                {msg && <p className={`mt-3 text-[13px] rounded-lg px-3 py-2 ${msg.type === "ok" ? "bg-emerald-400/10 text-emerald-300" : "bg-red-400/10 text-red-300"}`}>{msg.text}</p>}
                <p className="mt-3 text-[11px] text-white/45 leading-relaxed">Graus decimais WGS84 (ex.: −8,8383 / 13,2344). 1 ponto marca um local, 2 medem a distância, 3 ou mais formam um perímetro.</p>
            </div>

            {drawnInfo && (
                <div className="sig-glass absolute left-1/2 -translate-x-1/2 bottom-8 z-10 px-4 py-2 !rounded-full text-sm font-medium">
                    {drawnInfo}
                </div>
            )}
        </div>
    );
}
