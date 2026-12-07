import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

type Pt = { lat: number; lng: number } | null | undefined;

const pin = (emoji: string, bg: string) => L.divIcon({
  className: '',
  html: `<div style="width:38px;height:38px;border-radius:999px;background:${bg};display:flex;align-items:center;justify-content:center;font-size:20px;box-shadow:0 4px 12px rgba(0,0,0,.25);border:3px solid #fff">${emoji}</div>`,
  iconSize: [38, 38],
  iconAnchor: [19, 19],
});

/** Mapa (OpenStreetMap) com a loja e o entregador; o entregador anda conforme a localização chega. */
export function DeliveryMap({ store, courier, me, className = 'h-56' }: { store?: Pt; courier?: Pt; me?: Pt; className?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marks = useRef<{ store?: L.Marker; courier?: L.Marker; me?: L.Marker }>({});
  const fitted = useRef(false);

  useEffect(() => {
    if (!el.current || map.current) return;
    map.current = L.map(el.current, { zoomControl: false, attributionControl: true }).setView([-8.6, -38.57], 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© OpenStreetMap',
    }).addTo(map.current);
    return () => { map.current?.remove(); map.current = null; marks.current = {}; fitted.current = false; };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const set = (key: 'store' | 'courier' | 'me', p: Pt, icon: L.DivIcon) => {
      const cur = marks.current[key];
      if (!p) { cur?.remove(); delete marks.current[key]; return; }
      if (cur) cur.setLatLng([p.lat, p.lng]);
      else marks.current[key] = L.marker([p.lat, p.lng], { icon }).addTo(m);
    };
    set('store', store, pin('🏪', '#ffd000'));
    set('courier', courier, pin('🛵', '#d90b12'));
    set('me', me, pin('📍', '#1a1a1a'));
    const pts = [store, courier, me].filter(Boolean) as { lat: number; lng: number }[];
    if (!pts.length) return;
    if (!fitted.current) {
      if (pts.length === 1) m.setView([pts[0].lat, pts[0].lng], 16);
      else m.fitBounds(L.latLngBounds(pts.map(p => [p.lat, p.lng] as [number, number])), { padding: [40, 40], maxZoom: 16 });
      fitted.current = true;
    } else if (courier && !m.getBounds().contains([courier.lat, courier.lng])) {
      m.panTo([courier.lat, courier.lng]);
    }
  }, [store?.lat, store?.lng, courier?.lat, courier?.lng, me?.lat, me?.lng]);

  return <div ref={el} className={`w-full rounded-2xl overflow-hidden z-0 ${className}`} />;
}

export default DeliveryMap;
