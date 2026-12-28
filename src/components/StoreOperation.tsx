import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Bike, ChevronDown, ChevronUp, Loader2, MapPin } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { translateError } from '../lib/errorMessages';
import type { Order } from '../helpers/useOrders';
import type { Delivery } from '../helpers/couriers';
import { isCounter, paysOnDelivery } from '../helpers/orderKind';
import type { FleetPin } from './admin/FleetMap';

const FleetMap = lazy(() => import('./admin/FleetMap'));

type Live = {
  access: 'off' | 'free' | 'paid'; name: string; lat: number | null; lng: number | null; radius: number; online: number;
  free: { key: string; lat: number; lng: number; vehicle: string }[];
  runs: { order_id: string; courier: string; lat: number | null; lng: number | null; at: string | null }[];
  own: string[];
  stores: { id: string; name: string; lat: number; lng: number; open: boolean }[];
};

const RED = '#d90b12', GREEN = '#1b7a3a', BLUE = '#1d5fd1', DARK = '#3d3a35', GREY = '#a39c90';
const minutes = (iso: string | null | undefined, now: number) => iso ? Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000)) : 0;
const since = (m: number) => m < 1 ? 'agora' : m < 60 ? `há ${m} min` : `há ${Math.floor(m / 60)} h`;

/** Mapa da operação da loja: entregadores livres, as entregas dela e as outras lojas. */
export function StoreOperation({ restaurantId, orders, deliveries, onChanged, onSetup, collapsible = false }: {
  restaurantId: string; orders: Order[]; deliveries: Record<string, Delivery>; onChanged: () => void | Promise<void>; onSetup?: () => void; collapsible?: boolean;
}) {
  const [live, setLive] = useState<Live | null>(null);
  const [stale, setStale] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [open, setOpen] = useState(!collapsible);
  const [sel, setSel] = useState<string | null>(null);
  const [showStores, setShowStores] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('store_operation_live', { p_restaurant: restaurantId });
    setNow(Date.now());
    if (error) setStale(true); // mantém o último mapa; sem o SQL a parte simplesmente não aparece
    else { setLive(data as Live); setStale(false); }
  }, [restaurantId]);

  // Mudou alguma corrida da loja: busca de novo na hora, sem esperar o relógio.
  const runsKey = Object.values(deliveries).map(d => `${d.id}${d.status}${d.courier_id ?? ''}`).sort().join();
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 15000);
    const vis = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [load, runsKey]);

  const active = useMemo(() => orders.flatMap(o => {
    const d = deliveries[o.id];
    return d && ['searching', 'accepted', 'picked_up'].includes(d.status) ? [{ o, d }] : [];
  }).sort((a, b) => +new Date(a.d.requested_at) - +new Date(b.d.requested_at)), [orders, deliveries]);

  const pins = useMemo<FleetPin[]>(() => {
    if (!live) return [];
    const l: FleetPin[] = [];
    if (showStores) for (const s of live.stores) l.push({ id: `s:${s.id}`, lat: s.lat, lng: s.lng, kind: 'store', color: s.open ? DARK : GREY, faded: !s.open, label: `${s.name}, ${s.open ? 'aberta' : 'fechada'}` });
    if (live.lat != null && live.lng != null) l.push({ id: 'me', lat: live.lat, lng: live.lng, kind: 'store', color: RED, label: `${live.name} (sua loja)` });
    for (const c of live.free) l.push({ id: `f:${c.key}`, lat: Number(c.lat), lng: Number(c.lng), kind: 'courier', color: GREEN, label: 'Entregador livre' });
    // Um entregador pode levar mais de um pedido da loja: um marcador só, com todos os números.
    const by = new Map<string, FleetPin>();
    for (const r of live.runs) {
      const n = orders.find(o => o.id === r.order_id)?.order_number;
      if (r.lat == null || r.lng == null) continue;
      const k = `${r.courier}${r.lat}${r.lng}`, p = by.get(k);
      if (p) { p.label += `, #${n ?? ''}`; if (sel === `r:${r.order_id}`) p.id = sel; }
      else by.set(k, { id: `r:${r.order_id}`, lat: r.lat, lng: r.lng, kind: 'courier', color: BLUE, label: `${r.courier}, pedido #${n ?? ''}` });
    }
    return [...l, ...by.values()];
  }, [live, orders, showStores, sel]);

  if (!live || live.access === 'off') return null;
  const noPlace = live.lat == null || live.lng == null;
  const free = live.free.length;
  const count = (s: Delivery['status']) => active.filter(x => x.d.status === s).length;
  const waiting = orders.filter(o => ['preparing', 'ready'].includes(o.status) && !isCounter(o) && !paysOnDelivery(o)
    && (!deliveries[o.id] || deliveries[o.id].status === 'cancelled') && !live.own.includes(o.id));

  async function request(o: Order) {
    setBusy(o.id);
    const { data, error } = await supabase.rpc('store_request_courier', { p_order: o.id });
    setBusy(null);
    if (error) { toast.error(translateError(error)); return; }
    const n = (data as { notified?: number })?.notified ?? 0;
    toast.success(n > 0 ? `${n} ${n === 1 ? 'entregador avisado' : 'entregadores avisados'}. O primeiro que aceitar leva.` : 'Pedido de entregador aberto. Nenhum disponível agora: avisaremos quem ficar disponível.');
    await onChanged();
  }

  const freeText = noPlace ? 'Marque a localização da loja' : free === 0 ? 'Nenhum entregador livre agora' : free === 1 ? '1 entregador livre agora' : `${free} entregadores livres agora`;
  const head = (
    <>
      <span className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 text-white ${free > 0 ? 'bg-[#1b7a3a]' : 'bg-[#6b655c]'}`}><Bike size={18} /></span>
      <span className="flex-1 min-w-0 text-left">
        <span className="block font-bold text-[#1a1a1a]">{freeText}</span>
        <span className="block text-[13px] text-[#555]">{live.online} online no PaPum{active.length > 0 && `, ${active.length === 1 ? '1 entrega sua' : `${active.length} entregas suas`} em andamento`}</span>
      </span>
    </>
  );

  return (
    <section aria-label="Mapa da operação" className={collapsible ? 'rounded-2xl border border-[#e6e0d4] bg-white mb-5' : 'bg-white rounded-3xl p-5'}>
      {collapsible
        ? <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open} className="w-full flex items-center gap-3 p-4">{head}<span className="text-[13px] font-bold text-[#c4080f] shrink-0">Mapa</span>{open ? <ChevronUp size={18} className="text-[#777]" /> : <ChevronDown size={18} className="text-[#777]" />}</button>
        : <h3 className="m-0 mb-4 text-[19px] font-black tracking-tight text-[#1a1a1a]">Mapa da operação</h3>}

      {open && (
        <div className={`grid grid-cols-[minmax(0,1fr)] gap-4 ${collapsible ? 'px-4 pb-4' : 'lg:grid-cols-[340px_minmax(0,1fr)]'}`}>
          <div className="min-w-0 flex flex-col gap-3">
            {!collapsible && <div className="flex items-center gap-3">{head}</div>}
            {stale && <p className="text-[13px] font-semibold text-[#8a5000]">Sem conexão. Mostrando a última posição.</p>}
            {noPlace && (
              <div className="rounded-2xl bg-[#fff4dc] p-3 text-[13px] text-[#6b4400]">
                <p className="flex gap-2"><MapPin size={16} className="shrink-0 mt-0.5" /> Marque onde fica a loja em “Entregadores PaPum”, na aba Pedidos, para pedir entregador.</p>
                {onSetup && <button type="button" onClick={onSetup} className="mt-2 h-10 px-4 rounded-xl bg-[#1a1a1a] text-white font-bold">Marcar localização</button>}
              </div>
            )}
            <dl className="grid grid-cols-3 gap-2">
              {([['Buscando', count('searching'), 'bg-[#fff4dc] text-[#8a5000]'], ['Indo à loja', count('accepted'), 'bg-[#e9f0ff] text-[#1a4fae]'], ['Em entrega', count('picked_up'), 'bg-[#e8f6ec] text-[#1b7a3a]']] as const).map(([l, n, c]) => (
                <div key={l} className={`p-2.5 rounded-2xl flex flex-col-reverse justify-end ${c}`}><dt className="text-[12px] font-bold">{l}</dt><dd className="m-0 text-[22px] font-black leading-tight">{n}</dd></div>
              ))}
            </dl>

            <div className={`space-y-2 ${collapsible ? '' : 'lg:max-h-[300px] lg:overflow-y-auto'}`}>
              {waiting.map(o => (
                <div key={o.id} className="flex items-center gap-3 p-3 rounded-2xl bg-[#f7f5f0]">
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-bold text-[#1a1a1a] truncate">#{o.order_number} {o.client_name || 'Cliente'}</p>
                    <p className="text-[12px] text-[#555]">Sem entregador</p>
                  </div>
                  <button type="button" onClick={() => void request(o)} disabled={busy !== null || noPlace} className="shrink-0 h-10 px-3 rounded-xl bg-[#1a1a1a] text-white text-[13px] font-bold flex items-center gap-1.5 disabled:opacity-50">
                    {busy === o.id && <Loader2 size={14} className="animate-spin" />} Pedir entregador
                  </button>
                </div>
              ))}
              {active.map(({ o, d }) => {
                const run = live.runs.find(r => r.order_id === o.id);
                const id = `r:${o.id}`;
                const text = d.status === 'searching' ? `Buscando entregador ${since(minutes(d.requested_at, now))}`
                  : d.status === 'accepted' ? `${run?.courier ?? 'Entregador'} indo à loja, aceitou ${since(minutes(d.accepted_at, now))}`
                  : `${run?.courier ?? 'Entregador'} em entrega, saiu ${since(minutes(d.picked_at, now))}`;
                return (
                  <button key={o.id} type="button" disabled={run?.lat == null} onClick={() => setSel(s => s === id ? null : id)} aria-pressed={sel === id}
                    className={`w-full text-left p-3 rounded-2xl border-2 bg-white ${sel === id ? 'border-[#1d5fd1]' : 'border-[#ece7dc] enabled:hover:border-[#cfc7b8]'}`}>
                    <span className="block text-[14px] font-bold text-[#1a1a1a] truncate">#{o.order_number} {o.client_name || 'Cliente'}</span>
                    <span className="block text-[13px] text-[#555]">{text}</span>
                  </button>
                );
              })}
              {active.length === 0 && waiting.length === 0 && <p className="py-3 text-[14px] text-[#666]">Nenhuma entrega agora. Os pedidos aceitos aparecem aqui para você pedir entregador.</p>}
            </div>
          </div>

          <div className="min-w-0">
            <Suspense fallback={<div className={`rounded-2xl bg-[#efebe3] animate-pulse ${collapsible ? 'h-72' : 'h-[420px]'}`} />}>
              <FleetMap pins={pins} selected={sel} onSelect={id => setSel(id.startsWith('r:') ? id : null)} className={collapsible ? 'h-72' : 'h-[420px]'} />
            </Suspense>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-[#555]">
              {([[RED, 'Sua loja'], [GREEN, 'Entregador livre'], [BLUE, 'Com pedido seu']] as const).map(([c, l]) => <span key={l} className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full" style={{ background: c }} />{l}</span>)}
              <label className="flex items-center gap-2 min-h-9 cursor-pointer"><input type="checkbox" checked={showStores} onChange={e => setShowStores(e.target.checked)} className="w-4 h-4 accent-[#d90b12]" />Outras lojas ({live.stores.length})</label>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
