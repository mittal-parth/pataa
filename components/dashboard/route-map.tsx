"use client";

import { useEffect, useRef, useState } from "react";
import { LngLatBounds, Map as MapLibre, Marker, NavigationControl, type GeoJSONSource } from "maplibre-gl";
import type { LatLng, MapPin } from "@/lib/types";
import { Button } from "@/components/ui/button";
import "maplibre-gl/dist/maplibre-gl.css";

const streetTiles = process.env.NEXT_PUBLIC_STREET_TILES || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const satelliteTiles = process.env.NEXT_PUBLIC_SATELLITE_TILES;
const satelliteAttribution = process.env.NEXT_PUBLIC_SATELLITE_ATTRIBUTION;

/** Shows Place and Waypoint pins on a shared MapLibre map. */
export function RouteMap({ center, pins, onMove, onPick, line = false }: {
  center: LatLng;
  pins: MapPin[];
  onMove: (id: string, coords: LatLng) => void;
  onPick?: (coords: LatLng) => void;
  line?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const initial = useRef({ center, pins });
  const [map, setMap] = useState<MapLibre>();
  const [unavailable, setUnavailable] = useState(false);
  const [satellite, setSatellite] = useState(false);

  useEffect(() => {
    if (!container.current) return;
    const { center, pins } = initial.current;
    let instance: MapLibre;
    try {
      instance = new MapLibre({
        container: container.current,
        center: [center.lng, center.lat],
        zoom: 17,
        maxPitch: 0,
        scrollZoom: false,
        style: {
          version: 8,
          sources: {
            street: {
              type: "raster",
              tiles: [streetTiles],
              tileSize: 256,
              maxzoom: 19,
              attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
            },
            ...(satelliteTiles && satelliteAttribution ? {
              satellite: { type: "raster" as const, tiles: [satelliteTiles], tileSize: 256, attribution: satelliteAttribution },
            } : {}),
            route: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
          },
          layers: [
            { id: "street", type: "raster", source: "street" },
            ...(satelliteTiles && satelliteAttribution ? [{
              id: "satellite", type: "raster" as const, source: "satellite", layout: { visibility: "none" as const },
            }] : []),
            { id: "route", type: "line", source: "route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#215de5", "line-width": 4 } },
          ],
        },
      });
    } catch {
      setUnavailable(true);
      return;
    }

    instance.addControl(new NavigationControl({ showCompass: false }));
    if (pins.length > 1) {
      const bounds = new LngLatBounds();
      for (const { coords } of pins) bounds.extend([coords.lng, coords.lat]);
      instance.fitBounds(bounds, { padding: 54, maxZoom: 18, duration: 0 });
    }
    instance.once("load", () => setMap(instance));
    return () => instance.remove();
  }, []);

  useEffect(() => {
    if (!map) return;
    const markers = pins.map(({ id, label, number, coords }) => {
      const element = document.createElement("button");
      element.type = "button";
      element.className = "flex size-11 cursor-grab items-center justify-center rounded-full border-2 border-white bg-blue-700 font-semibold text-white shadow focus-visible:outline-2 active:cursor-grabbing";
      element.textContent = String(number);
      element.setAttribute("aria-label", `Move pin for ${label || `waypoint ${number}`}`);
      const marker = new Marker({ element, draggable: true }).setLngLat([coords.lng, coords.lat]).addTo(map);
      marker.on("dragend", () => {
        const { lat, lng } = marker.getLngLat().wrap();
        onMove(id, { lat, lng });
        requestAnimationFrame(() => map.getContainer().querySelector<HTMLButtonElement>(`[data-pin-id="${id}"]`)?.focus());
      });
      element.dataset.pinId = id;
      element.addEventListener("keydown", (event) => {
        const offsets: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
        const offset = offsets[event.key];
        if (!offset) return;
        event.preventDefault();
        event.stopPropagation();
        const point = map.project(marker.getLngLat());
        const step = event.shiftKey ? 10 : 1;
        const { lat, lng } = map.unproject([point.x + offset[0] * step, point.y + offset[1] * step]).wrap();
        marker.setLngLat([lng, lat]);
        marker.fire("dragend");
      });
      return marker;
    });
    map.getSource<GeoJSONSource>("route")?.setData({
      type: "FeatureCollection",
      features: line && pins.length > 1 ? [{
        type: "Feature", properties: {},
        geometry: { type: "LineString", coordinates: pins.map(({ coords }) => [coords.lng, coords.lat]) },
      }] : [],
    });
    return () => markers.forEach((marker) => marker.remove());
  }, [map, pins, line, onMove]);

  useEffect(() => {
    if (!map || !onPick) return;
    const subscription = map.on("click", (event) => {
      const { lat, lng } = event.lngLat.wrap();
      onPick({ lat, lng });
    });
    return () => subscription.unsubscribe();
  }, [map, onPick]);

  useEffect(() => {
    if (!map?.getLayer("satellite")) return;
    map.setLayoutProperty("street", "visibility", satellite ? "none" : "visible");
    map.setLayoutProperty("satellite", "visibility", satellite ? "visible" : "none");
  }, [map, satellite]);

  return (
    <div className="relative">
      <div ref={container} className="h-64 w-full overflow-hidden rounded-lg border bg-muted sm:h-80" aria-label="Route map" hidden={unavailable} />
      {unavailable && <p role="status" className="rounded-lg border p-3 text-sm text-muted-foreground">The map couldn’t open on this device. You can enter coordinates below.</p>}
      {map && satelliteTiles && satelliteAttribution && (
        <Button type="button" variant="outline" className="absolute top-2 left-2" aria-pressed={satellite} onClick={() => setSatellite(!satellite)}>
          Satellite
        </Button>
      )}
    </div>
  );
}
