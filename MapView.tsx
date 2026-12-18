import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export interface MapMarker {
  id: string;
  lat: number;
  lon: number;
  label: string;
  color: string;
  draggable?: boolean;
}

interface Props {
  center: [number, number];
  markers: MapMarker[];
  height?: number;
  zoom?: number;
  fit?: boolean;
  onMarkerDragEnd?: (id: string, lat: number, lon: number) => void;
  onMapClick?: (lat: number, lon: number) => void;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string
  ));
}

export default function MapView({
  center, markers, height = 280, zoom = 14, fit = false, onMarkerDragEnd, onMapClick,
}: Props) {
  const elRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const cbRef = useRef({ onMarkerDragEnd, onMapClick });
  cbRef.current = { onMarkerDragEnd, onMapClick };

  useEffect(() => {
    if (!elRef.current || mapRef.current) return;
    const map = L.map(elRef.current, { scrollWheelZoom: false }).setView(center, zoom);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => {
      cbRef.current.onMapClick?.(e.latlng.lat, e.latlng.lng);
    });
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    const sizeTimer = window.setTimeout(() => map.invalidateSize(), 50);
    return () => {
      window.clearTimeout(sizeTimer);
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setView(center);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center[0], center[1]]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const bounds: L.LatLngExpression[] = [];
    markers.forEach((m) => {
      if (m.lat == null || m.lon == null || Number.isNaN(m.lat) || Number.isNaN(m.lon)) return;
      const icon = L.divIcon({
        className: 'map-pin',
        html: `<div class="map-pin-inner"><span class="map-pin-dot" style="background:${m.color}"></span><span class="map-pin-label">${escapeHtml(m.label)}</span></div>`,
        iconSize: [190, 28],
        iconAnchor: [14, 14],
      });
      const marker = L.marker([m.lat, m.lon], { icon, draggable: Boolean(m.draggable) }).addTo(layer);
      if (m.draggable) {
        marker.on('dragend', () => {
          const pos = marker.getLatLng();
          cbRef.current.onMarkerDragEnd?.(m.id, pos.lat, pos.lng);
        });
      }
      bounds.push([m.lat, m.lon]);
    });
    if (fit && bounds.length > 0) {
      map.fitBounds(bounds as L.LatLngBoundsExpression, { padding: [40, 40], maxZoom: 15 });
    }
  }, [markers, fit, zoom]);

  return <div ref={elRef} className="map" style={{ height }} aria-label="Map" role="application" />;
}
