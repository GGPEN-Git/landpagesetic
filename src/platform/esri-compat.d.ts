// Compatibilidade: o @arcgis/core 5.x deixou de publicar o namespace global `__esri`.
// Os tipos de geometria/camadas apontam para as classes reais; os "*Properties"
// (objectos autocast) ficam abertos.
/* eslint-disable @typescript-eslint/no-explicit-any */
declare namespace __esri {
    type Extent = import("@arcgis/core/geometry/Extent").default;
    type Geometry = import("@arcgis/core/geometry/types").GeometryUnion;
    type Point = import("@arcgis/core/geometry/Point").default;
    type Polygon = import("@arcgis/core/geometry/Polygon").default;
    type Polyline = import("@arcgis/core/geometry/Polyline").default;
    type Graphic = import("@arcgis/core/Graphic").default;
    type Layer = import("@arcgis/core/layers/Layer").default;
    type Renderer = import("@arcgis/core/renderers/Renderer").default;
    type SimpleRenderer = import("@arcgis/core/renderers/SimpleRenderer").default;
    type LocatorSearchSource = import("@arcgis/core/widgets/Search/LocatorSearchSource").default;
    type SimpleRendererProperties = any;
    type UniqueValueRendererProperties = any;
    type LabelClassProperties = any;
    type PopupTemplateProperties = any;
    type SimpleMarkerSymbolProperties = any;
    type SimpleFillSymbolProperties = any;
    type SimpleLineSymbolProperties = any;
    type PictureMarkerSymbolProperties = any;
}
