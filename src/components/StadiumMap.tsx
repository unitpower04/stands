import { Map as MLMap, NavigationControl, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource, type MapLayerMouseEvent, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { FeatureCollection, Point } from "geojson";
import { useEffect, useRef } from "react";
import { GLYPHS, LABEL_TILES, SAT_TILES } from "../config";
import type { Club, Stadium } from "../lib/types";

setWorkerUrl(workerUrl);

// Hinweis: Die stilisierten 3D-Modelle (scripts/lib/designer.mjs, Spalte stadiums.model) sind vorerst ausgeblendet –
// die Karte zeigt Punkte, deren Größe sich nach der Liga richtet.

const DE_BOUNDS: [[number, number], [number, number]] = [
  [5.6, 47.2],
  [15.2, 55.1],
];
const UNVISITED = "#8b929b";

export interface StadiumMapProps {
  stadiums: Stadium[];
  clubsByStadium: Map<string, Club[]>;
  /** Liga-Ebene je Stadion (1 = Bundesliga) – bestimmt die Punktgröße */
  tiers: Map<string, number>;
  visited: Map<string, number>;
  /** Stadien, zu denen ein Spiel geplant ist (Ring in Akzentfarbe) */
  planned?: Set<string>;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  className?: string;
}

/** Vereinsfarbe für besuchte Stadien (bei sehr dunkler Primärfarbe die Zweitfarbe) */
export function clubColor(clubs: Club[] | undefined) {
  const c = clubs?.[0];
  const primary = c?.color_primary || "#c6f432";
  const secondary = c?.color_secondary || "#ffffff";
  const dark = ["#1a1a1a", "#000000", "#111111"].includes(primary.toLowerCase());
  return dark && secondary.toLowerCase() !== "#ffffff" ? secondary : primary;
}

type DataProps = Pick<StadiumMapProps, "stadiums" | "clubsByStadium" | "tiers" | "visited" | "planned">;

function pointData(p: DataProps): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: p.stadiums.map((s) => {
      const n = p.visited.get(s.id) || 0;
      // 6 = Amateurplatz; besuchte Amateurplätze früher zeigen (wie Oberliga)
      const tier = Math.min(p.tiers.get(s.id) ?? 5, n > 0 ? 5 : 6);
      return {
        type: "Feature",
        geometry: { type: "Point", coordinates: [s.lng, s.lat] },
        properties: {
          sid: s.id,
          name: s.name,
          tier,
          visited: n > 0 ? 1 : 0,
          planned: p.planned?.has(s.id) ? 1 : 0,
          color: n > 0 ? clubColor(p.clubsByStadium.get(s.id)) : UNVISITED,
        },
      };
    }),
  };
}

/** Wert je Ebene: Bundesliga, 2. Liga, 3. Liga, Regionalliga, Oberliga (und frühere Stadien), Amateurplatz */
const byTier = (t1: number, t2: number, t3: number, t4: number, t5: number, t6: number): ExpressionSpecification => ["match", ["get", "tier"], 1, t1, 2, t2, 3, t3, 4, t4, 5, t5, t6];
/** Sichtbarkeit: Regionalliga ab Zoom ~6,5, Oberliga ab ~8, Amateurplätze ab ~10; ganz nah ausblenden, damit das Stadion im Satellitenbild frei ist */
const fade = (v: number): ExpressionSpecification => [
  "interpolate", ["linear"], ["zoom"],
  5.6, byTier(v, v, v, 0, 0, 0), 6.6, byTier(v, v, v, v, 0, 0), 7.4, byTier(v, v, v, v, 0, 0), 8.2, byTier(v, v, v, v, v, 0),
  9.4, byTier(v, v, v, v, v, 0), 10.2, v, 14.5, v, 16, 0,
];

const STYLE: StyleSpecification = {
  version: 8,
  glyphs: GLYPHS,
  sources: {
    sat: {
      type: "raster",
      tiles: [SAT_TILES],
      tileSize: 256,
      maxzoom: 19,
      attribution: "Satellit © Esri, Maxar, Earthstar Geographics · Stadionlagen © OpenStreetMap-Mitwirkende",
    },
    labels: { type: "raster", tiles: [LABEL_TILES], tileSize: 256, maxzoom: 19 },
  },
  layers: [
    { id: "sat", type: "raster", source: "sat", paint: { "raster-saturation": -0.15, "raster-brightness-max": 0.92 } },
    { id: "labels", type: "raster", source: "labels", paint: { "raster-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0.9, 15, 0.35] } },
  ],
};

export default function StadiumMap(props: StadiumMapProps) {
  const { stadiums, clubsByStadium, tiers, visited, planned, selectedId, className } = props;
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const readyRef = useRef(false);
  const propsRef = useRef(props);
  const pendingRef = useRef<(() => void)[]>([]);
  useEffect(() => {
    propsRef.current = props;
  });

  // Karte einmalig anlegen
  useEffect(() => {
    if (!ref.current) return;
    const map = new MLMap({
      container: ref.current,
      style: STYLE,
      bounds: DE_BOUNDS,
      fitBoundsOptions: { padding: 24 },
      maxPitch: 60,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    map.addControl(new NavigationControl({ visualizePitch: true }), "top-right");

    map.on("load", () => {
      // Quellenhinweis eingeklappt starten (Tipp auf "i" klappt ihn auf)
      ref.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
      map.addSource("points", { type: "geojson", data: pointData(propsRef.current) });

      map.addLayer({
        id: "points-halo",
        type: "circle",
        source: "points",
        filter: ["==", ["get", "visited"], 1],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, byTier(13, 9, 7, 0, 0, 0), 7.5, byTier(17, 13, 10, 8, 5, 0), 12, byTier(22, 18, 15, 13, 11, 9)],
          "circle-color": ["get", "color"],
          "circle-opacity": fade(0.3),
          "circle-blur": 0.7,
        },
      });
      map.addLayer({
        id: "points",
        type: "circle",
        source: "points",
        layout: { "circle-sort-key": ["-", 7, ["get", "tier"]] },
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, byTier(7, 4.5, 3, 0, 0, 0), 6, byTier(9, 6, 4.2, 2.5, 0, 0), 7.5, byTier(10, 7.5, 5.5, 4, 2, 0), 11, byTier(12, 10, 8, 6.5, 5, 3.5), 15, byTier(14, 12, 10.5, 9, 8, 7)],
          "circle-color": ["get", "color"],
          "circle-stroke-color": ["case", ["==", ["get", "visited"], 1], "#ffffff", ["==", ["get", "planned"], 1], "#c6f432", "#2a323c"],
          "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 5, ["case", ["==", ["get", "planned"], 1], 2.5, 1.2], 9, ["case", ["==", ["get", "planned"], 1], 3, 2]],
          "circle-opacity": fade(1),
          "circle-stroke-opacity": fade(1),
        },
      });
      const label = (id: string, tiersIn: number[], minzoom: number) =>
        map.addLayer({
          id,
          type: "symbol",
          source: "points",
          minzoom,
          filter: ["in", ["get", "tier"], ["literal", tiersIn]],
          layout: {
            "text-field": ["get", "name"],
            "text-font": ["Noto Sans Bold"],
            "text-size": ["interpolate", ["linear"], ["zoom"], minzoom, 11, 14, 14],
            "text-offset": [0, 1.3],
            "text-anchor": "top",
            "text-optional": true,
            "symbol-sort-key": ["get", "tier"],
          },
          paint: { "text-color": "#ffffff", "text-halo-color": "rgba(0,0,0,0.85)", "text-halo-width": 1.6 },
        });
      label("labels-top", [1, 2], 6.5);
      label("labels-low", [3, 4], 9);
      label("labels-amateur", [5], 11);
      label("labels-grounds", [6], 13);

      map.on("mouseenter", "points", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "points", () => (map.getCanvas().style.cursor = ""));
      map.on("click", (e: MapLayerMouseEvent) => {
        // etwas großzügiger als der Punkt selbst (Finger); der nächste Punkt gewinnt
        const r = 12;
        const hits = map.queryRenderedFeatures(
          [
            [e.point.x - r, e.point.y - r],
            [e.point.x + r, e.point.y + r],
          ],
          { layers: ["points"] },
        );
        if (!hits.length) return propsRef.current.onSelect?.(null);
        const dist = (f: (typeof hits)[number]) => {
          const p = map.project((f.geometry as Point).coordinates as [number, number]);
          return Math.hypot(p.x - e.point.x, p.y - e.point.y);
        };
        const best = hits.reduce((a, b) => (dist(b) < dist(a) ? b : a));
        propsRef.current.onSelect?.(best.properties?.sid as string);
      });
      readyRef.current = true;
      const fns = pendingRef.current;
      pendingRef.current = [];
      fns.forEach((fn) => fn());
    });

    return () => {
      readyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Daten aktualisieren (Besuche/Pläne ändern Farben)
  useEffect(() => {
    const apply = () => (mapRef.current?.getSource("points") as GeoJSONSource | undefined)?.setData(pointData({ stadiums, clubsByStadium, tiers, visited, planned }));
    if (readyRef.current) apply();
    else pendingRef.current.push(apply);
  }, [stadiums, clubsByStadium, tiers, visited, planned]);

  // Auswahl: zum Stadion fliegen (Satellitenbild von schräg oben); Amateurplätze kommen evtl. erst später aus dem Katalog
  const selectedLoaded = !!selectedId && stadiums.some((s) => s.id === selectedId);
  useEffect(() => {
    if (!selectedId || !selectedLoaded) return;
    const go = () => {
      const map = mapRef.current;
      const s = propsRef.current.stadiums.find((x) => x.id === selectedId);
      if (!map || !s) return;
      const mobile = window.innerWidth < 768;
      map.flyTo({
        center: [s.lng, s.lat],
        zoom: 16,
        pitch: 45,
        bearing: (s.bearing || 0) - 20,
        duration: 2400,
        essential: true,
        padding: mobile ? { top: 0, bottom: Math.round(window.innerHeight * 0.45), left: 0, right: 0 } : { top: 0, bottom: 0, left: 420, right: 0 },
      });
    };
    if (readyRef.current) go();
    else pendingRef.current.push(go);
  }, [selectedId, selectedLoaded]);

  return (
    <div className={className ?? "absolute inset-0"}>
      <div ref={ref} style={{ width: "100%", height: "100%" }} />
    </div>
  );
}
