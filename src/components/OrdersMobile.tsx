import { useContext, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ArrowLeft, Bike, Check, ChevronRight, Loader2, MapPin, MessageCircle, Inbox } from 'lucide-react';
import type { Order, OrderStatus } from '../helpers/useOrders';
import type { Delivery } from '../helpers/couriers';
import { supabase } from '../lib/supabase';
import { translateError } from '../lib/errorMessages';
import { nextLabel, formatPrice, useOrderActions } from './orderShared';
import { CourierAllowedContext } from './CourierStore';
import { OwnCourierButton, useOwnCouriers } from './OwnCouriers';
import { CashBox } from './Cash';
import { isCounter, isPickup, isWhats, paysOnDelivery } from '../helpers/orderKind';
import { Detail, useStoreInfo, useNow, ago, payLabel } from './OrdersDesk';

type Stage = 'new' | 'prep' | 'wait' | 'route';

const active = (d?: Delivery) => !!d && d.status !== 'cancelled' && d.status !== 'delivered';
function stageOf(o: Order, d?: Delivery): Stage {
  if (o.status === 'pending' || o.status === 'awaiting_payment') return 'new';
  if (d?.status === 'picked_up' || (o.status === 'ready' && !active(d))) return 'route';
  if (d?.status === 'searching' || d?.status === 'accepted') return 'wait';
  return 'prep';
}
const STAGES: [Stage, string][] = [['new', 'Análise'], ['prep', 'Preparo'], ['wait', 'Entregador'], ['route', 'Em rota']];
/** Mesmas cores das colunas do computador. */
const TONE: Record<Stage, { on: string; text: string; dot: string }> = {
  new: { on: 'bg-[#fdecec] border-[#f3b4b4]', text: 'text-[#c4080f]', dot: 'bg-[#d90b12]' },
  prep: { on: 'bg-[#fff4dc] border-[#f6dc9c]', text: 'text-[#a35f00]', dot: 'bg-[#e8930c]' },
  wait: { on: 'bg-[#f3ecff] border-[#d8c6fb]', text: 'text-[#6b3fc4]', dot: 'bg-[#7c4ddb]' },
  route: { on: 'bg-[#e9f0ff] border-[#c3d5fb]', text: 'text-[#1d5fd1]', dot: 'bg-[#1d5fd1]' },
};

/** "3:05" até o cancelamento automático. */
function useLeft(since: string, minutes: number) {
  const now = useNow(1000);
  const left = Math.max(0, Math.floor((new Date(since).getTime() + minutes * 60000 - now) / 1000));
  return { left, text: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` };
}

function useCourierName(d?: Delivery) {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (!d?.courier_id) { setName(null); return; }
    supabase.rpc('delivery_courier_info', { p_delivery: d.id }).then(({ data }) => setName((data as { name?: string } | null)?.name?.split(' ')[0] ?? null));
  }, [d?.courier_id, d?.id]);
  return name;
}

function statusLine(o: Order, d: Delivery | undefined, courier: string | null, now: number, own?: string | null) {
  if (d?.status === 'searching') return `Procurando entregador · ${ago(d.requested_at, now)}`;
  if (d?.status === 'accepted') return `${courier ?? 'Entregador'} a caminho da loja`;
  if (d?.status === 'picked_up') return `${courier ?? 'Entregador'} levando ao cliente`;
  if (o.status === 'ready') return `${own ? `Saiu com ${own}` : 'Saiu para entrega'} · ${ago(o.created_at, now)}`;
  if (o.status === 'preparing') return `Em preparo · ${ago(o.created_at, now)}${own ? ` · ${own}` : ''}`;
  return ago(o.created_at, now);
}

/** Pedido em destaque: itens, endereço e a ação principal ao alcance do dedo. */
function HeroCard({ order, delivery, onUpdateStatus, acceptMinutes, unread, onOpen }: {
  order: Order; delivery?: Delivery; onUpdateStatus: (id: string, s: OrderStatus) => Promise<void>; acceptMinutes: number; unread: number; onOpen: () => void;
}) {
  const { next, updating, advance, cancel, canCancel } = useOrderActions(order, delivery, onUpdateStatus);
  const pending = order.status === 'pending';
  const { left, text } = useLeft(order.pending_since ?? order.created_at, acceptMinutes);
  const courier = useCourierName(delivery);
  const own = useOwnCouriers()?.nameOf(order.id);
  const now = useNow();
  return (
    <div className={`rounded-3xl bg-white overflow-hidden shadow-sm ${pending ? 'border-2 border-[#d90b12]' : 'border border-[#ece7dc]'}`}>
      {pending ? (
        <div className={`flex items-center justify-between px-4 py-2.5 text-white text-[15px] font-bold ${left <= 60 ? 'bg-[#d90b12] animate-pulse' : 'bg-[#d90b12]'}`}>
          <span>{left > 0 ? <>Aceite em <span className="tabular-nums">{text}</span></> : 'Tempo esgotado'}</span>
          <span className="text-[13px] text-white/90">{payLabel(order)}</span>
        </div>
      ) : (
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#f7f5f0] text-[13px] font-bold text-[#555]">
          <span className="truncate">{statusLine(order, delivery, courier, now, own)}</span>
          <span className="text-[#888] font-semibold shrink-0 ml-2">{payLabel(order)}</span>
        </div>
      )}
      <button type="button" onClick={onOpen} className="w-full text-left px-4 pt-4">
        <div className="flex items-start justify-between gap-3">
          <span className="font-black text-[#d90b12] text-[26px] leading-none">#{order.order_number}</span>
          <span className="font-black text-[#1a1a1a] text-[20px] leading-none">{formatPrice(order.total)}</span>
        </div>
        <p className="mt-1.5 font-bold text-[17px] text-[#1a1a1a] flex items-center gap-2">
          {order.client_name || 'Cliente'}
          {isWhats(order) && <span className="inline-flex items-center h-5 px-2 rounded-full bg-[#e6f6ea] text-[#14532d] text-[11px] font-bold">WhatsApp</span>}
          {unread > 0 && <span className="inline-flex items-center gap-0.5 h-5 px-1.5 rounded-full bg-[#ffd000] text-[11px] font-black"><MessageCircle size={11} />{unread}</span>}
        </p>
        <div className="mt-2 space-y-1">
          {order.items.map((i, k) => (
            <p key={k} className="text-[15px] text-[#333]">
              <b className="text-[#d90b12]">{i.quantity}×</b> {i.name}
              {!!i.options?.length && <span className="text-[13px] text-[#888]"> · {i.options.map(o => o.name).join(', ')}</span>}
              {i.note && <span className="block ml-6 text-[13px] font-semibold text-[#b4432d]">Obs.: {i.note}</span>}
            </p>
          ))}
        </div>
        {order.notes && <p className="mt-2 rounded-xl bg-[#fff8e6] text-[#7a4d00] text-[13px] font-semibold px-3 py-1.5">Obs.: {order.notes}</p>}
        <p className="mt-2 text-[14px] text-[#777] flex items-start gap-1.5"><MapPin size={15} className="mt-0.5 shrink-0" /> {order.delivery_address}</p>
        <CashBox order={order} className="mt-2" />
        <p className="mt-1 text-[12px] font-bold text-[#d90b12] flex items-center gap-0.5">Ver pedido completo <ChevronRight size={13} /></p>
      </button>
      {order.status !== 'pending' && !isPickup(order) && <div className="px-4 pt-3 empty:hidden"><OwnCourierButton order={order} delivery={delivery} /></div>}
      {(next || canCancel) && (
        <div className="flex gap-2.5 p-4">
          {next && (
            <button onClick={() => void advance()} disabled={updating}
              className={`flex-[2] h-14 rounded-2xl text-white text-[17px] font-black flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] transition ${pending ? 'bg-[#2e9e4f]' : 'bg-[#d90b12]'}`}>
              {updating ? <Loader2 size={18} className="animate-spin" /> : <Check size={20} strokeWidth={3} />} {pending ? 'Aceitar pedido' : nextLabel(order)}
            </button>
          )}
          {canCancel && (
            <button onClick={() => void cancel()} disabled={updating} className="flex-1 h-14 rounded-2xl border-2 border-red-200 text-[#d90b12] text-[16px] font-black disabled:opacity-50">
              {pending ? 'Recusar' : 'Cancelar'}
            </button>
          )}
        </div>
      )}
      {!next && !canCancel && <div className="h-4" />}
    </div>
  );
}

/** Pedido compacto na etapa atual (toque para destacar). */
function CompactCard({ order, acceptMinutes, unread, onPick }: { order: Order; acceptMinutes: number; unread: number; onPick: () => void }) {
  const { text } = useLeft(order.pending_since ?? order.created_at, acceptMinutes);
  const now = useNow();
  return (
    <button type="button" onClick={onPick} className="w-full text-left rounded-3xl bg-white shadow-sm px-4 py-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-black text-[#d90b12] text-[20px]">#{order.order_number}</span>
        {order.status === 'pending'
          ? <span className="px-2.5 py-1 rounded-full bg-[#d90b12] text-white text-[12px] font-black tabular-nums">NOVO · {text}</span>
          : <span className="text-[13px] font-bold text-[#1a1a1a]">{formatPrice(order.total)} <span className="text-[#aaa] font-semibold">· {ago(order.created_at, now)}</span></span>}
      </div>
      <p className="font-bold text-[16px] text-[#1a1a1a] flex items-center gap-2">
        {order.client_name || 'Cliente'}
        {unread > 0 && <span className="inline-flex items-center gap-0.5 h-5 px-1.5 rounded-full bg-[#ffd000] text-[11px] font-black"><MessageCircle size={11} />{unread}</span>}
      </p>
      <p className="text-[14px] text-[#888] truncate">{order.items.map(i => `${i.quantity}× ${i.name}`).join(', ')}</p>
    </button>
  );
}

/** Linha de ação rápida para pedidos de outras etapas. */
function QuickRow({ order, delivery, canCourier, onDeliveryChange, onUpdateStatus, onOpen }: {
  order: Order; delivery?: Delivery; canCourier: boolean; onDeliveryChange: () => void; onUpdateStatus: (id: string, s: OrderStatus) => Promise<void>; onOpen: () => void;
}) {
  const { next, updating, advance } = useOrderActions(order, delivery, onUpdateStatus);
  const [busy, setBusy] = useState(false);
  const courier = useCourierName(delivery);
  const own = useOwnCouriers()?.nameOf(order.id);
  const now = useNow();
  const moving = delivery?.status === 'accepted' || delivery?.status === 'picked_up';

  async function requestCourier() {
    setBusy(true);
    const { data, error } = await supabase.rpc('store_request_courier', { p_order: order.id });
    setBusy(false);
    if (error) { toast.error(translateError(error)); return; }
    const n = (data as { notified?: number })?.notified ?? 0;
    toast.success(n > 0 ? `${n} ${n === 1 ? 'entregador avisado' : 'entregadores avisados'}.` : 'Pedido de entregador aberto. Avisaremos quem ficar disponível.');
    onDeliveryChange();
  }

  let action: React.ReactNode = null;
  if (moving) {
    action = <button onClick={onOpen} aria-label="Ver no mapa" className="w-14 h-14 rounded-2xl bg-[#eaf1ff] text-[#1d5fd1] flex items-center justify-center shrink-0"><MapPin size={22} /></button>;
  } else if (order.status === 'preparing' && !active(delivery) && canCourier) {
    action = <button onClick={() => void requestCourier()} disabled={busy} className="h-12 px-4 rounded-2xl bg-[#1a1a1a] text-white text-[14px] font-bold flex items-center gap-2 shrink-0 disabled:opacity-50">{busy ? <Loader2 size={16} className="animate-spin" /> : <Bike size={17} />} Pedir entregador</button>;
  } else if (next && order.status !== 'pending') {
    action = <button onClick={() => void advance()} disabled={updating} className="h-12 px-4 rounded-2xl bg-[#d90b12] text-white text-[13px] font-bold shrink-0 disabled:opacity-50">{nextLabel(order)}</button>;
  }

  return (
    <div className="rounded-3xl bg-white shadow-sm px-4 py-3.5 flex items-center gap-3">
      <button type="button" onClick={onOpen} className="flex-1 min-w-0 text-left">
        <p className="font-bold text-[16px] text-[#1a1a1a] truncate"><span className="text-[#d90b12]">#{order.order_number}</span> {order.client_name || 'Cliente'}</p>
        <p className={`text-[14px] truncate ${moving ? 'text-[#1d5fd1] font-semibold' : 'text-[#888]'}`}>{statusLine(order, delivery, courier, now, own)}</p>
      </button>
      {action}
    </div>
  );
}

/** Pedidos no celular: abas por etapa, pedido em destaque e ações rápidas. */
export function OrdersMobile({ restaurantId, orders, onUpdateStatus, unread, onChat, acceptMinutes, deliveries, onDeliveryChange }: {
  restaurantId: string; orders: Order[]; onUpdateStatus: (id: string, s: OrderStatus) => Promise<void>;
  unread: Record<string, number>; onChat: (id: string) => void; acceptMinutes: number;
  deliveries: Record<string, Delivery>; onDeliveryChange: () => void;
}) {
  const { store, storeName } = useStoreInfo(restaurantId);
  const courierAllowed = useContext(CourierAllowedContext);
  const groups = useMemo(() => {
    const g: Record<Stage, Order[]> = { new: [], prep: [], wait: [], route: [] };
    for (const o of orders) g[stageOf(o, deliveries[o.id])].push(o);
    g.new.sort((a, b) => +new Date(a.pending_since ?? a.created_at) - +new Date(b.pending_since ?? b.created_at)); // mais urgente primeiro
    return g;
  }, [orders, deliveries]);
  const [stage, setStage] = useState<Stage>(() => (STAGES.find(([k]) => groups[k].length)?.[0] ?? 'new'));
  const [focus, setFocus] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  // Chegou pedido novo: vai para "Novos".
  const newCount = groups.new.length;
  const [lastNew, setLastNew] = useState(newCount);
  useEffect(() => { if (newCount > lastNew) setStage('new'); setLastNew(newCount); }, [newCount, lastNew]);

  const list = groups[stage];
  const hero = list.find(o => o.id === focus) ?? list[0];
  const rest = list.filter(o => o !== hero);
  const others = STAGES.filter(([k]) => k !== stage).flatMap(([k]) => groups[k]).slice(0, 8);
  const opened = orders.find(o => o.id === openId) ?? null;

  useEffect(() => { document.body.style.overflow = opened ? 'hidden' : ''; return () => { document.body.style.overflow = ''; }; }, [opened]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-1.5">
        {STAGES.map(([k, l]) => {
          const on = stage === k;
          const t = TONE[k];
          const n = groups[k].length;
          const sum = groups[k].reduce((a, o) => a + Number(o.total), 0);
          return (
            <button key={k} onClick={() => { setStage(k); setFocus(null); }}
              className={`relative py-2 px-1 rounded-2xl border leading-tight text-center transition ${on ? `${t.on} shadow-sm` : 'bg-white border-[#ece7dc]'}`}>
              {k === 'new' && n > 0 && !on && <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#d90b12] animate-pulse" />}
              <span className={`block text-[20px] font-black ${on || n ? t.text : 'text-[#bbb]'}`}>{n}</span>
              <span className={`block text-[12px] font-bold truncate ${on ? t.text : 'text-[#555]'}`}>{l}</span>
              <span className={`block text-[10px] font-semibold tabular-nums truncate ${on ? t.text : 'text-[#aaa]'} opacity-80`}>{formatPrice(sum)}</span>
            </button>
          );
        })}
      </div>

      {hero ? (
        <HeroCard key={hero.id} order={hero} delivery={deliveries[hero.id]} onUpdateStatus={onUpdateStatus} acceptMinutes={acceptMinutes}
          unread={unread[hero.id] ?? 0} onOpen={() => setOpenId(hero.id)} />
      ) : (
        <div className="rounded-3xl bg-white/70 text-center py-10 text-[#aaa]">
          <Inbox size={32} className="mx-auto mb-1.5 opacity-50" />
          <p className="text-sm">Nenhum pedido em {STAGES.find(([k]) => k === stage)?.[1].toLowerCase()}</p>
        </div>
      )}
      {rest.map(o => <CompactCard key={o.id} order={o} acceptMinutes={acceptMinutes} unread={unread[o.id] ?? 0} onPick={() => setFocus(o.id)} />)}

      {others.length > 0 && (
        <>
          <p className="pt-2 text-[13px] font-black uppercase tracking-wider text-[#aaa]">Ação rápida em outras etapas</p>
          {others.map(o => (
            <QuickRow key={o.id} order={o} delivery={deliveries[o.id]} canCourier={!!store && courierAllowed && !paysOnDelivery(o) && !isCounter(o)} onDeliveryChange={onDeliveryChange}
              onUpdateStatus={onUpdateStatus} onOpen={() => setOpenId(o.id)} />
          ))}
        </>
      )}

      {opened && (
        <div className="fixed inset-0 z-50 bg-[#f7f5f0] overflow-y-auto animate-fade-in-up">
          <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-[#ece7dc] px-3 pt-[calc(env(safe-area-inset-top,0px)+0.5rem)] pb-2 flex items-center gap-2">
            <button onClick={() => setOpenId(null)} className="w-10 h-10 rounded-full flex items-center justify-center text-[#1a1a1a]" aria-label="Voltar"><ArrowLeft size={22} /></button>
            <span className="font-bold text-[#1a1a1a]">Pedido #{opened.order_number}</span>
          </div>
          <div className="p-4 pb-[calc(env(safe-area-inset-bottom,0px)+2rem)]">
            <Detail order={opened} delivery={deliveries[opened.id]} onUpdateStatus={onUpdateStatus} unread={unread[opened.id] ?? 0}
              onChat={() => onChat(opened.id)} acceptMinutes={acceptMinutes} onDeliveryChange={onDeliveryChange} store={store} storeName={storeName} />
          </div>
        </div>
      )}
    </div>
  );
}
