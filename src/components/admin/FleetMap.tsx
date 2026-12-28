import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export type FleetPin = { id: string; lat: number; lng: number; label: string; color: string; kind: 'courier' | 'store'; faded?: boolean };

const icon = (p: FleetPin, on: boolean) => {
  const size = p.kind === 'store' ? 30 : on ? 44 : 36;
  return L.divIcon({
    className: '',
    html: `<div style="width:${size}px;height:${size}px;border-radius:${p.kind === 'store' ? '9px' : '999px'};background:${p.color};opacity:${p.faded ? 0.6 : 1};display:flex;align-items:center;justify-content:center;font-size:${size / 2}px;box-shadow:0 3px 10px rgba(0,0,0,.3);border:3px solid ${on ? '#1a1a1a' : '#fff'}">${p.kind === 'store' ? '🏪' : '🛵'}</div>`,
    iconSize: [size, size], iconAnchor: [size / 2, size / 2],
  });
};

/** Mapa da frota: todos os entregadores online e as lojas com corrida em andamento. */
export default function FleetMap({ pins, selected, onSelect, className = '' }: { pins: FleetPin[]; selected: string | null; onSelect: (id: string) => void; className?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marks = useRef(new Map<string, L.Marker>());
  const fitted = useRef(false);
  const select = useRef(onSelect);
  select.current = onSelect;

  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current, { attributionControl: true }).setView([-8.6, -38.57], 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
    map.current = m;
    const store = marks.current;
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    return () => { ro.disconnect(); m.remove(); map.current = null; store.clear(); fitted.current = false; };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const alive = new Set(pins.map(p => p.id));
    marks.current.forEach((mk, id) => { if (!alive.has(id)) { mk.remove(); marks.current.delete(id); } });
    for (const p of pins) {
      let mk = marks.current.get(p.id);
      if (!mk) {
        mk = L.marker([p.lat, p.lng], { keyboard: false }).addTo(m);
        if (p.kind === 'courier') mk.on('click', () => select.current(p.id));
        mk.bindTooltip('', { direction: 'top', offset: [0, -16] });
        marks.current.set(p.id, mk);
      }
      mk.setLatLng([p.lat, p.lng]);
      mk.setIcon(icon(p, p.id === selected));
      mk.setZIndexOffset(p.kind === 'courier' ? 500 : 0);
      // Nó de texto: o nome vem do cadastro e não pode virar HTML.
      const t = document.createElement('span'); t.textContent = p.label; mk.setTooltipContent(t);
    }
    if (!fitted.current && pins.length) {
      m.fitBounds(L.latLngBounds(pins.map(p => [p.lat, p.lng] as [number, number])), { padding: [50, 50], maxZoom: 15 });
      fitted.current = true;
    }
  }, [pins, selected]);

  // Escolheu alguém na lista: o mapa vai até ele (só na troca, para não brigar com quem arrasta o mapa).
  useEffect(() => {
    const mk = selected ? marks.current.get(selected) : null;
    if (mk) map.current?.setView(mk.getLatLng(), Math.max(map.current.getZoom(), 15));
  }, [selected]);

  return <div ref={el} className={`w-full rounded-2xl overflow-hidden z-0 ${className}`} />;
}
