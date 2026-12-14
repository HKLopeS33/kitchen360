import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Check, ChevronDown, ChevronRight, ChevronUp, Loader2, Plus, Trash2, UserRound, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { translateError } from '../lib/errorMessages';
import type { Order } from '../helpers/useOrders';
import type { Delivery } from '../helpers/couriers';

/* Entregadores da própria loja: ela cadastra os nomes, escolhe quem leva cada
   pedido e vê quantas entregas cada um fez no dia. */

interface OwnCourier { id: string; name: string; active: boolean }
interface DayRow {
  courier_id: string; name: string; active: boolean; delivered: number; on_route: number;
  orders: { number: number; client: string | null; done: boolean; at: string }[];
}
interface Ctx {
  ready: boolean;
  couriers: OwnCourier[];                 // só os ativos
  nameOf: (orderId: string) => string | null;
  choose: (order: Order) => void;
  /** Antes de "Saiu para entrega": pergunta quem leva. false = a loja desistiu. */
  confirmDispatch: (order: Order, delivery?: Delivery) => Promise<boolean>;
  reload: () => Promise<void>;
  version: number;
}
const OwnCouriersContext = createContext<Ctx | null>(null);
export const useOwnCouriers = () => useContext(OwnCouriersContext);

const platformActive = (d?: Delivery) => !!d && d.status !== 'cancelled';

export function OwnCouriersProvider({ restaurantId, children }: { restaurantId: string; children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [all, setAll] = useState<OwnCourier[]>([]);
  const [byOrder, setByOrder] = useState<Record<string, string>>({});
  const [version, setVersion] = useState(0);
  const [sheet, setSheet] = useState<{ order: Order; dispatch: boolean } | null>(null);
  const resolver = useRef<((go: boolean) => void) | null>(null);

  const reload = useCallback(async () => {
    const [c, d] = await Promise.all([
      supabase.from('store_couriers').select('id, name, active').eq('restaurant_id', restaurantId).order('name'),
      supabase.from('store_deliveries').select('order_id, store_courier_id').eq('restaurant_id', restaurantId).order('assigned_at', { ascending: false }).limit(1000),
    ]);
    if (c.error || d.error) return; // SQL ainda não rodou ou sem internet: mantém o que tinha
    setAll((c.data ?? []) as OwnCourier[]);
    setByOrder(Object.fromEntries((d.data ?? []).map(r => [r.order_id, r.store_courier_id])));
    setReady(true);
  }, [restaurantId]);
  useEffect(() => {
    void reload();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void reload(); }, 20000);
    return () => clearInterval(t);
  }, [reload]);

  const close = (go: boolean) => { resolver.current?.(go); resolver.current = null; setSheet(null); };
  const couriers = useMemo(() => all.filter(c => c.active), [all]);

  async function assign(orderId: string, courierId: string | null) {
    const { error } = await supabase.rpc('store_assign_courier', { p_order: orderId, p_courier: courierId });
    if (error) { toast.error(translateError(error, 'Não foi possível escolher o entregador.')); return false; }
    setByOrder(prev => {
      const next = { ...prev };
      if (courierId) next[orderId] = courierId; else delete next[orderId];
      return next;
    });
    setVersion(v => v + 1);
    return true;
  }

  const value: Ctx = {
    ready, couriers, reload, version,
    nameOf: id => all.find(c => c.id === byOrder[id])?.name ?? null,
    choose: order => setSheet({ order, dispatch: false }),
    confirmDispatch: (order, delivery) => {
      if (!ready || !couriers.length || byOrder[order.id] || platformActive(delivery)) return Promise.resolve(true);
      return new Promise(resolve => { resolver.current = resolve; setSheet({ order, dispatch: true }); });
    },
  };

  return (
    <OwnCouriersContext.Provider value={value}>
      {children}
      {sheet && (
        <ChooseSheet order={sheet.order} dispatch={sheet.dispatch} couriers={couriers} current={byOrder[sheet.order.id] ?? null}
          onPick={async id => { if (await assign(sheet.order.id, id)) close(true); }} onSkip={() => close(true)} onClose={() => close(false)} />
      )}
    </OwnCouriersContext.Provider>
  );
}

function ChooseSheet({ order, dispatch, couriers, current, onPick, onSkip, onClose }: {
  order: Order; dispatch: boolean; couriers: OwnCourier[]; current: string | null;
  onPick: (id: string | null) => Promise<void>; onSkip: () => void; onClose: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, []);
  async function pick(id: string | null) {
    setBusy(id ?? 'none');
    await onPick(id);
    setBusy(null);
  }
  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label="Quem vai entregar?">
      <div className="absolute inset-0 bg-black/40 animate-fade-in" onClick={onClose} />
      <div className="relative w-full sm:max-w-sm max-h-[80vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col animate-slide-up">
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <div className="min-w-0">
            <p className="font-black text-[18px] text-[#1a1a1a]">Quem vai entregar?</p>
            <p className="text-sm text-[#666] truncate">Pedido #{order.order_number} · {order.client_name || 'Cliente'}</p>
          </div>
          <button onClick={onClose} aria-label="Fechar" className="w-10 h-10 -mr-2 -mt-1 rounded-full flex items-center justify-center text-[#666] hover:bg-gray-100"><X size={20} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 space-y-2">
          {couriers.map(c => (
            <button key={c.id} onClick={() => void pick(c.id)} disabled={!!busy} aria-pressed={current === c.id}
              className={`w-full min-h-14 px-4 rounded-2xl border-2 flex items-center gap-3 text-left text-[16px] font-bold disabled:opacity-60 ${current === c.id ? 'border-[#d90b12] bg-[#fff8ec] text-[#d90b12]' : 'border-[#ece7dc] text-[#1a1a1a] hover:border-[#ccc]'}`}>
              <UserRound size={18} className="shrink-0" />
              <span className="flex-1 min-w-0 truncate">{c.name}</span>
              {busy === c.id ? <Loader2 size={18} className="animate-spin" /> : current === c.id && <Check size={18} />}
            </button>
          ))}
        </div>
        <div className="px-5 pt-3 pb-5 safe-pb">
          {dispatch ? <button onClick={onSkip} disabled={!!busy} className="w-full h-11 text-sm font-bold text-[#666]">Sair sem escolher</button>
            : current && <button onClick={() => void pick(null)} disabled={!!busy} className="w-full h-11 text-sm font-bold text-red-600">Tirar entregador deste pedido</button>}
        </div>
      </div>
    </div>
  );
}

/** No pedido: mostra quem entrega e deixa escolher ou trocar. */
export function OwnCourierButton({ order, delivery, className = '' }: { order: Order; delivery?: Delivery; className?: string }) {
  const own = useOwnCouriers();
  if (!own?.ready || order.status === 'cancelled' || platformActive(delivery)) return null;
  const name = own.nameOf(order.id);
  if (!name && !own.couriers.length) return null;
  return (
    <button type="button" onClick={() => own.choose(order)}
      className={`w-full min-h-12 px-4 py-2 rounded-2xl border flex items-center gap-3 text-left bg-white ${name ? 'border-[#bfe5c9]' : 'border-[#ece7dc]'} hover:border-[#ccc] ${className}`}>
      <UserRound size={18} className={name ? 'text-[#1b7a3a] shrink-0' : 'text-[#888] shrink-0'} />
      <span className="flex-1 min-w-0">
        <span className="block text-[12px] text-[#666]">Entregador da loja</span>
        <span className="block text-[15px] font-bold text-[#1a1a1a] truncate">{name ?? 'Escolher quem vai entregar'}</span>
      </span>
      <span className="text-[13px] font-bold text-[#d90b12] flex items-center">{name && 'Trocar'}<ChevronRight size={16} /></span>
    </button>
  );
}

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Recife' });
const plural = (n: number) => `${n} ${n === 1 ? 'entrega' : 'entregas'}`;

/** Acima dos pedidos: cadastro dos entregadores e contagem do dia. */
export function OwnCouriersCard({ restaurantId, ordersKey }: { restaurantId: string; ordersKey: string }) {
  const own = useOwnCouriers();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(today);
  const [rows, setRows] = useState<DayRow[] | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = !!own?.ready;
  const version = own?.version ?? 0;
  const list = own?.couriers;

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    supabase.rpc('store_courier_day', { p_restaurant: restaurantId, p_day: day }).then(({ data, error }) => {
      if (!alive) return;
      if (error) { toast.error('Não foi possível carregar as entregas do dia.'); return; }
      setRows((data ?? []) as DayRow[]);
    });
    return () => { alive = false; };
  }, [ready, restaurantId, day, version, list, ordersKey]);

  if (!own?.ready) return null;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    const { error } = await supabase.rpc('store_courier_add', { p_restaurant: restaurantId, p_name: name });
    setBusy(false);
    if (error) { toast.error(translateError(error, 'Não foi possível cadastrar.')); return; }
    toast.success(`Entregador cadastrado: ${name.trim()}`);
    setName('');
    await own!.reload();
  }
  async function remove(id: string, label: string) {
    if (!confirm(`Remover ${label} da lista? As entregas que já fez continuam no histórico.`)) return;
    const { error } = await supabase.rpc('store_courier_remove', { p_courier: id });
    if (error) { toast.error(translateError(error, 'Não foi possível remover.')); return; }
    await own!.reload();
  }

  const isToday = day === today();
  const total = (rows ?? []).reduce((t, r) => t + r.delivered, 0);
  const summary = !own.couriers.length ? 'Cadastre quem entrega e conte as entregas do dia'
    : isToday && rows ? (total ? `Hoje: ${rows.filter(r => r.delivered).map(r => `${r.name} ${r.delivered}`).join(' · ')}` : 'Nenhuma entrega concluída hoje')
    : `${own.couriers.length} ${own.couriers.length === 1 ? 'cadastrado' : 'cadastrados'}`;

  return (
    <div className="rounded-2xl border border-[#ece7dc] bg-white mb-5 overflow-hidden">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-center gap-3 p-4 text-left">
        <span className="w-10 h-10 rounded-full bg-[#1a1a1a] text-white flex items-center justify-center shrink-0"><UserRound size={18} /></span>
        <span className="flex-1 min-w-0">
          <span className="block font-bold text-[#1a1a1a]">Meus entregadores</span>
          <span className="block text-[13px] text-[#666] truncate">{summary}</span>
        </span>
        {open ? <ChevronUp size={18} className="text-[#888]" /> : <ChevronDown size={18} className="text-[#888]" />}
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-4">
          <form onSubmit={add} className="flex gap-2">
            <input value={name} onChange={e => setName(e.target.value)} maxLength={40} aria-label="Nome do entregador" placeholder="Nome"
              className="flex-1 min-w-0 h-11 px-3 rounded-xl border border-gray-200 text-[15px] outline-none focus:border-[#d90b12]" />
            <button type="submit" disabled={busy || !name.trim()} className="h-11 px-4 rounded-xl bg-[#d90b12] text-white text-sm font-bold flex items-center gap-1.5 disabled:opacity-50">
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} Cadastrar
            </button>
          </form>

          {!!rows?.length || own.couriers.length > 0 ? (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <p className="text-sm font-bold text-[#1a1a1a]">{plural(total)} {isToday ? 'hoje' : 'no dia'}</p>
                <input type="date" value={day} max={today()} onChange={e => { if (e.target.value) { setDay(e.target.value); setDetail(null); } }} aria-label="Dia"
                  className="h-10 px-3 rounded-xl border border-gray-200 text-sm text-[#1a1a1a]" />
              </div>
              <ul className="divide-y divide-[#f0ece3]">
                {(rows ?? []).map(r => (
                  <li key={r.courier_id} className="py-1">
                    <div className="flex items-center gap-1">
                      <button type="button" disabled={!r.orders.length} aria-expanded={detail === r.courier_id}
                        onClick={() => setDetail(d => (d === r.courier_id ? null : r.courier_id))} className="flex-1 min-w-0 min-h-12 flex items-center gap-2 text-left">
                        <span className="flex-1 min-w-0">
                          <span className="block text-[15px] font-semibold text-[#1a1a1a] truncate">{r.name}{!r.active && <span className="font-normal text-[#666]"> (removido)</span>}</span>
                          {r.on_route > 0 && <span className="block text-xs text-[#1d5fd1] font-semibold">{r.on_route} em andamento</span>}
                        </span>
                        <span className="text-[15px] font-black text-[#1a1a1a] tabular-nums">{plural(r.delivered)}</span>
                        {r.orders.length > 0 && (detail === r.courier_id ? <ChevronUp size={16} className="text-[#888]" /> : <ChevronDown size={16} className="text-[#888]" />)}
                      </button>
                      {r.active && <button onClick={() => void remove(r.courier_id, r.name)} aria-label={`Remover ${r.name}`} className="w-11 h-11 rounded-full flex items-center justify-center text-[#888] hover:text-red-600 hover:bg-red-50"><Trash2 size={16} /></button>}
                    </div>
                    {detail === r.courier_id && (
                      <ul className="pb-2 space-y-1">
                        {r.orders.map(o => (
                          <li key={o.number} className="flex justify-between gap-3 text-[13px] text-[#555]">
                            <span className="truncate"><b className="text-[#d90b12]">#{o.number}</b> {o.client || 'Cliente'}</span>
                            <span className="shrink-0">{o.done ? new Date(o.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Recife' }) : 'em andamento'}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : <p className="text-[13px] text-[#666]">Depois de cadastrar, você escolhe o entregador em cada pedido. Se esquecer, perguntamos na hora do "Saiu para entrega".</p>}
        </div>
      )}
    </div>
  );
}
