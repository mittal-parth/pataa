"use client";

import { Select } from "@/components/ui/select";
import { useEffect, useRef, useState } from "react";
import { GeolocateControl, LngLatBounds, Map as MapLibre, Marker, NavigationControl, type GeoJSONSource } from "maplibre-gl";
import type { LatLng, MapPin } from "@/lib/types";
import { Layers } from "lucide-react";
import "maplibre-gl/dist/maplibre-gl.css";

const streetTiles = process.env.NEXT_PUBLIC_STREET_TILES || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const satelliteTiles = process.env.NEXT_PUBLIC_SATELLITE_TILES;
const satelliteAttribution = process.env.NEXT_PUBLIC_SATELLITE_ATTRIBUTION;

/** Shows Place and Waypoint pins on a shared MapLibre map. */
export function RouteMap({ center, pins, onMove, onPick, onLocate, line = false }: {
  center: LatLng;
  pins: MapPin[];
  onMove?: (id: string, coords: LatLng) => void;
  onPick?: (coords: LatLng) => void;
  onLocate?: (coords: LatLng) => void;
  line?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const initial = useRef({ center, pins });
  const [map, setMap] = useState<MapLibre>();
  const [unavailable, setUnavailable] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");
  const [layer, setLayer] = useState("soft");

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
            { id: "street", type: "raster", source: "street", paint: { "raster-saturation": -0.45, "raster-contrast": -0.08 } },
            ...(satelliteTiles && satelliteAttribution ? [{
              id: "satellite", type: "raster" as const, source: "satellite", layout: { visibility: "none" as const },
            }] : []),
            { id: "route", type: "line", source: "route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": getComputedStyle(container.current).getPropertyValue("--map-green").trim(), "line-width": 4 } },
          ],
        },
      });
    } catch {
      setUnavailable(true);
      return;
    }

    instance.addControl(new NavigationControl({ showCompass: false }));
    if (pins.length > 1 && !pins[0].href) {
      const bounds = new LngLatBounds();
      for (const { coords } of pins) bounds.extend([coords.lng, coords.lat]);
      instance.fitBounds(bounds, { padding: 54, maxZoom: 18, duration: 0 });
    }
    instance.once("load", () => setMap(instance));
    return () => instance.remove();
  }, []);

  useEffect(() => {
    if (!map) return;
    // Keep the library map framed around the search results as the list changes.
    if (pins[0]?.href) {
      const bounds = new LngLatBounds();
      for (const { coords } of pins) bounds.extend([coords.lng, coords.lat]);
      map.fitBounds(bounds, { padding: 46, maxZoom: 17, duration: 0 });
    }
    const markers = pins.map(({ id, label, number, coords, href }) => {
      const element = document.createElement(onMove ? "button" : href ? "a" : "span");
      if (element instanceof HTMLButtonElement) element.type = "button";
      if (element instanceof HTMLAnchorElement && href) element.href = href;
      element.className = onMove ? "map-pin movable" : "map-pin destination";
      element.textContent = onMove || href ? String(number) : "●";
      element.setAttribute("aria-label", onMove ? `Move pin for ${label || `waypoint ${number}`}` : label);
      const marker = new Marker({ element, draggable: Boolean(onMove) }).setLngLat([coords.lng, coords.lat]).addTo(map);
      if (!onMove) return marker;
      marker.on("dragend", () => {
        const { lat, lng } = marker.getLngLat().wrap();
        onMove(id, { lat, lng });
        requestAnimationFrame(() => map.getContainer().querySelector<HTMLButtonElement>(`[data-pin-id="${id}"]`)?.focus());
      });
      element.dataset.pinId = id;
      element.addEventListener("keydown", (event) => {
        if (!(event instanceof KeyboardEvent)) return;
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
    if (!map || !onLocate) return;
    const control = new GeolocateControl({
      positionOptions: { enableHighAccuracy: true, timeout: 10_000 },
      fitBoundsOptions: { maxZoom: 18 },
      showUserLocation: false,
    });
    control.on("geolocate", ({ coords }: GeolocationPosition) => {
      onLocate({ lat: coords.latitude, lng: coords.longitude });
      setLocationMessage("Pin set to your location. Drag it to adjust.");
    });
    control.on("error", ({ code }: GeolocationPositionError) => {
      setLocationMessage(code === 1
        ? "Location access was denied. Allow it in your browser settings or place the pin manually."
        : "Couldn’t find your location. Try again or place the pin manually.");
    });
    map.addControl(control, "top-right");
    return () => { if (map.hasControl(control)) map.removeControl(control); };
  }, [map, onLocate]);

  useEffect(() => {
    if (!map) return;
    map.setPaintProperty("street", "raster-saturation", layer === "soft" ? -0.45 : 0);
    map.setPaintProperty("street", "raster-contrast", layer === "soft" ? -0.08 : 0);
    if (map.getLayer("satellite")) {
      map.setLayoutProperty("street", "visibility", layer === "satellite" ? "none" : "visible");
      map.setLayoutProperty("satellite", "visibility", layer === "satellite" ? "visible" : "none");
    }
  }, [map, layer]);

  return <div className="map-frame">
    <div ref={container} className="map-canvas" aria-label="Route map" hidden={unavailable} />
    {unavailable && <p role="status" className="map-fallback">{onMove ? "The map couldn’t open on this device. You can enter coordinates below." : "The map couldn’t open on this device."}</p>}
    {map && <label className="map-layers"><Layers size={16} /><Select aria-label="Map style" value={layer} onChange={(event) => setLayer(event.target.value)}>
      <option value="soft">Soft streets</option><option value="street">Standard streets</option>
      {satelliteTiles && satelliteAttribution && <option value="satellite">Satellite</option>}
    </Select></label>}
    {locationMessage && <p role="status" className="mt-2 text-sm text-muted-foreground">{locationMessage}</p>}
  </div>;
}
