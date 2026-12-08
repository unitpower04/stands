import { Map as MLMap, NavigationControl, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource, type MapLayerMouseEvent, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { Feature, FeatureCollection, Geometry, Point } from "geojson";
import { useEffect, useRef } from "react";
import { GLYPHS, LABEL_TILES, SAT_TILES } from "../config";
import type { Club, Stadium } from "../lib/types";

setWorkerUrl(workerUrl);

// Farben für noch nicht besuchte Stadien (Grautöne wie ein unbemaltes Modell)
type Palette = Record<string, string>;
const GREY: Palette = {
  stand: "#9ea5ad",
  roof: "#dfe3e7",
  facade: "#7f868e",
  pitch: "#4d545b",
  pitch2: "#575e65",
  tower: "#bfc5cb",
  pylon: "#c9ced3",
  cube: "#3a4047",
  bank: "#6e757c",
  mast: "#8d949c",
  lamp: "#e9ecef",
};
const DE_BOUNDS: [[number, number], [number, number]] = [
  [5.6, 47.2],
  [15.2, 55.1],
];

export interface StadiumMapProps {
  stadiums: Stadium[];
  clubsByStadium: Map<string, Club[]>;
  visited: Map<string, number>;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  className?: string;
}

function lighten(hex: string, amt: number) {
  const m = hex.replace("#", "");
  const c = [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16));
  const l = c.map((v) => Math.round(v + (255 - v) * amt));
  return `#${l.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function darken(hex: string, amt: number) {
  const m = hex.replace("#", "");
  const c = [0, 2, 4].map((i) => Math.round(parseInt(m.slice(i, i + 2), 16) * (1 - amt)));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

// Besucht: Ränge + Fassade in Vereinsfarbe, weißes Dach, grüner Rasen – wie ein bemaltes Modell
function colorsFor(clubs: Club[] | undefined): Palette {
  const c = clubs?.[0];
  const primary = c?.color_primary || "#c6f432";
  const secondary = c?.color_secondary || "#ffffff";
  const dark = primary.toLowerCase() === "#1a1a1a";
  const accent = dark && secondary.toLowerCase() !== "#ffffff" ? secondary : primary;
  return {
    stand: dark ? "#3a3f45" : darken(primary, 0.15),
    roof: "#f3f4f6",
    facade: accent,
    pitch: "#3f9a3c",
    pitch2: "#4aa847",
    tower: "#e8e9eb",
    pylon: lighten(accent, 0.1),
    cube: "#20252b",
    bank: "#5d8a3e",
    mast: "#b9bec4",
    lamp: "#fffbe6",
  };
}

function modelData(stadiums: Stadium[], clubsByStadium: Map<string, Club[]>, visited: Map<string, number>): FeatureCollection {
  const features: Feature[] = [];
  for (const s of stadiums) {
    if (!s.model) continue;
    const isVisited = (visited.get(s.id) || 0) > 0;
    const col = isVisited ? colorsFor(clubsByStadium.get(s.id)) : GREY;
    for (const f of s.model.features) {
      features.push({
        type: "Feature",
        geometry: f.geometry as Geometry,
        properties: { sid: s.id, k: f.properties.k, h: f.properties.h, b: f.properties.b, color: col[f.properties.k] || col.stand },
      });
    }
  }
  return { type: "FeatureCollection", features };
}

function pointData(stadiums: Stadium[], clubsByStadium: Map<string, Club[]>, visited: Map<string, number>): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: stadiums.map((s) => {
      const n = visited.get(s.id) || 0;
      return {
        type: "Feature",
        geometry: { type: "Point", coordinates: [s.lng, s.lat] },
        properties: { sid: s.id, name: s.name, visited: n > 0 ? 1 : 0, count: n, color: n > 0 ? colorsFor(clubsByStadium.get(s.id)).stand : "#8b929b" },
      };
    }),
  };
}

const STYLE: StyleSpecification = {
  version: 8,
  glyphs: GLYPHS,
  sources: {
    sat: {
      type: "raster",
      tiles: [SAT_TILES],
      tileSize: 256,
      maxzoom: 19,
      attribution: "Satellit © Esri, Maxar, Earthstar Geographics · Stadionmodelle © OpenStreetMap-Mitwirkende",
    },
    labels: { type: "raster", tiles: [LABEL_TILES], tileSize: 256, maxzoom: 19 },
  },
  layers: [
    { id: "sat", type: "raster", source: "sat", paint: { "raster-saturation": -0.15, "raster-brightness-max": 0.92 } },
    { id: "labels", type: "raster", source: "labels", paint: { "raster-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0.9, 15, 0.35] } },
  ],
};

export default function StadiumMap({ stadiums, clubsByStadium, visited, selectedId, onSelect, className }: StadiumMapProps) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const readyRef = useRef(false);
  const onSelectRef = useRef(onSelect);
  const dataRef = useRef({ stadiums, clubsByStadium, visited });
  const animRef = useRef<number | null>(null);
  const pendingRef = useRef<(() => void)[]>([]);
  const whenReady = (fn: () => void) => (readyRef.current ? fn() : pendingRef.current.push(fn));
  onSelectRef.current = onSelect;
  dataRef.current = { stadiums, clubsByStadium, visited };

  // Karte einmalig anlegen
  useEffect(() => {
    if (!ref.current) return;
    const map = new MLMap({
      container: ref.current,
      style: STYLE,
      bounds: DE_BOUNDS,
      fitBoundsOptions: { padding: 24 },
      maxPitch: 75,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    map.addControl(new NavigationControl({ visualizePitch: true }), "top-right");

    map.on("load", () => {
      const { stadiums: st, clubsByStadium: cbs, visited: vis } = dataRef.current;
      map.addSource("models", { type: "geojson", data: modelData(st, cbs, vis) });
      map.addSource("points", { type: "geojson", data: pointData(st, cbs, vis) });

      map.addLayer({
        id: "models",
        type: "fill-extrusion",
        source: "models",
        minzoom: 12,
        paint: {
          "fill-extrusion-color": ["get", "color"],
          "fill-extrusion-height": ["get", "h"],
          "fill-extrusion-base": ["get", "b"],
          "fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0, 13.5, 0.96],
          "fill-extrusion-vertical-gradient": true,
        },
      });
      map.addLayer({
        id: "points-halo",
        type: "circle",
        source: "points",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 9, 10, 15],
          "circle-color": ["get", "color"],
          "circle-opacity": ["interpolate", ["linear"], ["zoom"], 13, ["*", 0.28, ["get", "visited"]], 15, 0],
          "circle-blur": 0.6,
        },
      });
      map.addLayer({
        id: "points",
        type: "circle",
        source: "points",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 4.5, 10, 7.5, 14, 9],
          "circle-color": ["get", "color"],
          "circle-stroke-color": ["case", ["==", ["get", "visited"], 1], "#ffffff", "#2a323c"],
          "circle-stroke-width": 2,
          "circle-opacity": ["interpolate", ["linear"], ["zoom"], 13.5, 1, 15, 0],
          "circle-stroke-opacity": ["interpolate", ["linear"], ["zoom"], 13.5, 1, 15, 0],
        },
      });
      map.addLayer({
        id: "points-label",
        type: "symbol",
        source: "points",
        minzoom: 6.5,
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Bold"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 6.5, 11, 14, 14],
          "text-offset": [0, 1.3],
          "text-anchor": "top",
          "text-optional": true,
        },
        paint: {
          "text-color": "#ffffff",
          "text-halo-color": "rgba(0,0,0,0.85)",
          "text-halo-width": 1.6,
          "text-opacity": ["interpolate", ["linear"], ["zoom"], 15, 1, 16.5, 0],
        },
      });

      const pick = (e: MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.sid as string | undefined;
        if (id) onSelectRef.current?.(id);
      };
      for (const l of ["points", "models"]) {
        map.on("click", l, pick);
        map.on("mouseenter", l, () => (map.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", l, () => (map.getCanvas().style.cursor = ""));
      }
      map.on("click", (e: MapLayerMouseEvent) => {
        const hits = map.queryRenderedFeatures(e.point, { layers: ["points", "models"] });
        if (!hits.length) onSelectRef.current?.(null);
      });
      readyRef.current = true;
      const fns = pendingRef.current;
      pendingRef.current = [];
      fns.forEach((fn) => fn());
    });

    return () => {
      readyRef.current = false;
      if (animRef.current) cancelAnimationFrame(animRef.current);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Daten aktualisieren (Besuche ändern Farben)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      (map.getSource("models") as GeoJSONSource | undefined)?.setData(modelData(stadiums, clubsByStadium, visited));
      (map.getSource("points") as GeoJSONSource | undefined)?.setData(pointData(stadiums, clubsByStadium, visited));
    };
    whenReady(apply);
  }, [stadiums, clubsByStadium, visited]);

  // Auswahl: hinfliegen und das Modell "aufbauen" (wächst aus dem Boden auf das echte Stadion)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedId) return;
    const s = dataRef.current.stadiums.find((x) => x.id === selectedId);
    if (!s) return;
    const go = () => {
      const rise = () => {
        if (animRef.current) cancelAnimationFrame(animRef.current);
        const t0 = performance.now();
        const dur = 1400;
        const step = (now: number) => {
          const t = Math.min((now - t0) / dur, 1);
          const f = 1 - Math.pow(1 - t, 3); // ease-out
          const sel: ExpressionSpecification = ["==", ["get", "sid"], s.id];
          map.setPaintProperty("models", "fill-extrusion-height", ["case", sel, ["*", ["get", "h"], f], ["get", "h"]] as ExpressionSpecification);
          map.setPaintProperty("models", "fill-extrusion-base", ["case", sel, ["*", ["get", "b"], f], ["get", "b"]] as ExpressionSpecification);
          if (t < 1) animRef.current = requestAnimationFrame(step);
          else {
            map.setPaintProperty("models", "fill-extrusion-height", ["get", "h"]);
            map.setPaintProperty("models", "fill-extrusion-base", ["get", "b"]);
            animRef.current = null;
          }
        };
        animRef.current = requestAnimationFrame(step);
      };
      const mobile = window.innerWidth < 768;
      map.flyTo({
        center: [s.lng, s.lat],
        zoom: 16.1,
        pitch: 58,
        bearing: (s.bearing || 0) - 25,
        duration: 2600,
        essential: true,
        padding: mobile ? { top: 0, bottom: Math.round(window.innerHeight * 0.45), left: 0, right: 0 } : { top: 0, bottom: 0, left: 420, right: 0 },
      });
      // Modell vor der Landung flach machen, nach der Landung wachsen lassen
      map.setPaintProperty("models", "fill-extrusion-height", ["case", ["==", ["get", "sid"], s.id], 0, ["get", "h"]]);
      map.setPaintProperty("models", "fill-extrusion-base", ["case", ["==", ["get", "sid"], s.id], 0, ["get", "b"]]);
      map.once("moveend", rise);
    };
    whenReady(go);
  }, [selectedId]);

  return (
    <div className={className ?? "absolute inset-0"}>
      <div ref={ref} style={{ width: "100%", height: "100%" }} />
    </div>
  );
}
