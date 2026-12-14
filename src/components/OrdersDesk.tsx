import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { MapPin, MessageCircle, Printer, CheckCircle, XCircle, Clock, Inbox } from 'lucide-react';
import type { Order, OrderStatus } from '../helpers/useOrders';
import type { Delivery } from '../helpers/couriers';
import { supabase } from '../lib/supabase';
import { chatOpen } from './OrderChat';
import { OrderCourierBox } from './CourierStore';
import { OwnCourierButton, useOwnCouriers } from './OwnCouriers';
import { SoldOutButton, AcceptCountdown, NEXT_LABEL, formatPrice, useOrderActions } from './orderShared';

const DeliveryMap = lazy(() => import('./DeliveryMap'));

type Filter = 'all' | 'new' | 'prep' | 'delivery';

const deliveryActive = (d?: Delivery) => !!d && d.status !== 'cancelled' && d.status !== 'delivered';
const inDelivery = (o: Order, d?: Delivery) => o.status === 'ready' || (deliveryActive(d) && o.status !== 'pending');
const matches = (f: Filter, o: Order, d?: Delivery) =>
  f === 'all' ? true
    : f === 'new' ? o.status === 'pending' || o.status === 'awaiting_payment'
    : f === 'prep' ? o.status === 'preparing' && !inDelivery(o, d)
    : inDelivery(o, d);

/** Selo da linha: o que está acontecendo agora com o pedido. */
function rowBadge(o: Order, d?: Delivery): { label: string; cls: string } {
  if (o.status === 'pending') return { label: 'Novo', cls: 'bg-[#d90b12] text-white' };
  if (o.status === 'awaiting_payment') return { label: 'Pagamento', cls: 'bg-orange-50 text-orange-600' };
  if (o.status === 'delivered') return { label: 'Entregue', cls: 'bg-gray-100 text-gray-500' };
  if (o.status === 'cancelled') return { label: 'Cancelado', cls: 'bg-red-50 text-red-600' };
  if (d?.status === 'searching') return { label: 'Procurando', cls: 'bg-[#fff3cc] text-[#7a4d00]' };
  if (d?.status === 'accepted') return { label: 'Entregador', cls: 'bg-[#fff3cc] text-[#7a4d00]' };
  if (d?.status === 'picked_up' || o.status === 'ready') return { label: 'Em rota', cls: 'bg-[#e6f6ea] text-[#1b7a3a]' };
  return { label: 'Preparo', cls: 'bg-blue-50 text-blue-700' };
}

export function useNow(ms = 15000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}
export function ago(since: string, now: number) {
  const min = Math.max(0, Math.floor((now - new Date(since).getTime()) / 60000));
  if (min < 1) return 'agora';
  if (min < 60) return `${min} min`;
  return new Date(since).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
const hhmm = (d: string) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const itemsLine = (o: Order) => o.items.map(i => `${i.quantity}× ${i.name}`).join(', ');

export function payLabel(o: Order) {
  const m = o.payment_method === 'pix' ? 'Pix' : o.payment_method === 'card' || o.payment_method === 'credit_card' ? 'Cartão' : o.payment_method ? o.payment_method : '';
  const s = o.payment_status === 'approved' ? 'aprovado' : o.payment_status === 'pending' ? 'pendente' : '';
  return [m, s].filter(Boolean).join(' ');
}

/** Comanda simples para a cozinha/entrega. */
function printOrder(o: Order, storeName?: string, courier?: string | null) {
  const w = window.open('', '_blank', 'width=380,height=640');
  if (!w) return;
  const esc = (t: unknown) => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  const items = o.items.map(i => `<tr><td><b>${i.quantity}×</b> ${esc(i.name)}${(i.options ?? []).map(op => `<div class="s">+ ${esc(op.name)}</div>`).join('')}${i.note ? `<div class="s"><b>Obs.: ${esc(i.note)}</b></div>` : ''}</td><td class="r">${formatPrice(i.price * i.quantity)}</td></tr>`).join('');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Pedido #${o.order_number}</title><style>
    body{font-family:system-ui,Arial,sans-serif;width:72mm;margin:0 auto;padding:8px;color:#000;font-size:13px}
    h1{font-size:20px;margin:4px 0}table{width:100%;border-collapse:collapse}td{padding:4px 0;vertical-align:top;border-bottom:1px dashed #999}
    .r{text-align:right;white-space:nowrap}.s{font-size:11px;margin-left:12px}.t{font-size:16px;font-weight:800}hr{border:0;border-top:1px dashed #000}
  </style></head><body>
    <div>${esc(storeName ?? 'PaPum')}</div><h1>Pedido #${o.order_number}</h1>
    <div>${new Date(o.created_at).toLocaleString('pt-BR')}</div><hr>
    <div><b>${esc(o.client_name)}</b></div><div>${esc(o.delivery_address)}</div>${o.notes ? `<div><b>Obs.: ${esc(o.notes)}</b></div>` : ''}<hr>
    <table>${items}</table>
    ${Number(o.delivery_fee ?? 0) > 0 ? `<table><tr><td>Entrega</td><td class="r">${formatPrice(Number(o.delivery_fee))}</td></tr></table>` : ''}
    <table><tr><td class="t">Total</td><td class="r t">${formatPrice(o.total)}</td></tr></table>
    <div>${esc(payLabel(o))}</div>
    ${courier ? `<div><b>Entregador: ${esc(courier)}</b></div>` : ''}
    <script>window.onload=()=>{window.print();setTimeout(()=>window.close(),300)}</script>
  </body></html>`);
  w.document.close();
}

/** Barra de etapas do pedido. */
function Steps({ order, delivery }: { order: Order; delivery?: Delivery }) {
  if (order.status === 'cancelled') return <div className="rounded-xl bg-red-50 text-red-700 text-sm font-bold px-4 py-3">Pedido cancelado{order.cancel_reason === 'auto_timeout' ? ' automaticamente (não foi aceito a tempo)' : ''}{order.refund_status === 'refunded' ? ' · valor estornado' : order.refund_status === 'queued' ? ' · estorno em andamento' : order.refund_status === 'failed' ? ' · estorno pendente' : ''}</div>;
  const courier = !!delivery && delivery.status !== 'cancelled';
  const labels = courier ? ['Recebido', 'Em preparo', 'Entregador', 'Em rota', 'Entregue'] : ['Recebido', 'Em preparo', 'Saiu p/ entrega', 'Entregue'];
  let level = 0;
  const s: OrderStatus = order.status;
  if (s === 'pending') level = 1;
  else if (s === 'preparing') level = courier && delivery!.status !== 'searching' ? 3 : 2;
  else if (s === 'ready') level = courier ? (delivery!.status === 'picked_up' ? 4 : delivery!.status === 'searching' ? 2 : 3) : 3;
  else if (s === 'delivered') level = labels.length;
  return (
    <div className="grid gap-2 sm:gap-3" style={{ gridTemplateColumns: `repeat(${labels.length}, minmax(0,1fr))` }}>
      {labels.map((l, i) => (
        <div key={l}>
          <div className={`h-1.5 rounded-full ${i < level ? 'bg-[#d90b12]' : 'bg-[#ece7dc]'}`} />
          <p className={`mt-2 text-[11px] sm:text-[12px] leading-tight font-bold ${i < level ? 'text-[#1a1a1a]' : 'text-[#aaa]'}`}>{l}</p>
        </div>
      ))}
    </div>
  );
}

export function Detail({ order, delivery, onUpdateStatus, unread, onChat, acceptMinutes, onDeliveryChange, store, storeName }: {
  order: Order; delivery?: Delivery; onUpdateStatus: (id: string, s: OrderStatus) => Promise<void>; unread: number; onChat: () => void;
  acceptMinutes: number; onDeliveryChange: () => void; store: { lat: number; lng: number } | null; storeName?: string;
}) {
  const { next, updating, advance, cancel, canCancel } = useOrderActions(order, delivery, onUpdateStatus);
  const ownName = useOwnCouriers()?.nameOf(order.id);
  const fee = Number(order.delivery_fee ?? 0);
  const subtotal = order.items.reduce((t, i) => t + i.price * i.quantity, 0);
  const courierPt = delivery && delivery.courier_lat != null && delivery.courier_lng != null && deliveryActive(delivery)
    ? { lat: delivery.courier_lat, lng: delivery.courier_lng } : null;
  const showMap = !!store || !!courierPt;

  const actions = (next || canCancel) && (
    <div className="flex gap-3">
      {canCancel && (
        <button onClick={() => void cancel()} disabled={updating} className="flex-1 h-12 rounded-xl border-2 border-red-200 text-red-600 font-bold flex items-center justify-center gap-1.5 hover:bg-red-50 disabled:opacity-50">
          <XCircle size={17} /> Cancelar pedido
        </button>
      )}
      {next && (
        <button onClick={() => void advance()} disabled={updating} className="flex-[1.4] h-12 rounded-xl bg-[#d90b12] hover:bg-[#b8070d] text-white font-bold flex items-center justify-center gap-1.5 shadow-[0_4px_14px_rgba(217,11,18,0.25)] disabled:opacity-50">
          <CheckCircle size={17} /> {NEXT_LABEL[order.status]}
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-5 animate-fade-in-up" key={order.id}>
      {order.status === 'pending' && <div className="rounded-xl overflow-hidden"><AcceptCountdown since={order.pending_since ?? order.created_at} minutes={acceptMinutes} /></div>}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[240px]">
          <p className="text-[13px] text-[#888]">Pedido · {hhmm(order.created_at)}{payLabel(order) ? ` · ${payLabel(order)}` : ''}</p>
          <h2 className="text-[22px] sm:text-[28px] leading-tight font-black text-[#1a1a1a] truncate">#{order.order_number} · {order.client_name || 'Cliente'}</h2>
          <p className="text-sm text-[#666] flex items-start gap-1.5 mt-0.5"><MapPin size={15} className="mt-0.5 shrink-0" /> {order.delivery_address}</p>
        </div>
        <div className="flex gap-2 shrink-0">
          <button onClick={onChat} className="relative h-11 px-4 rounded-xl border border-[#e6e1d6] bg-white font-bold text-sm text-[#1a1a1a] flex items-center gap-2 hover:border-[#ccc]">
            <MessageCircle size={16} /> {chatOpen(order.status, order.created_at) ? 'Conversar' : 'Ver conversa'}
            {unread > 0 && <span className="absolute -top-2 -right-2 min-w-[20px] h-5 px-1.5 rounded-full bg-[#d90b12] text-white text-[11px] font-black flex items-center justify-center">{unread}</span>}
          </button>
          <button onClick={() => printOrder(order, storeName, ownName)} className="h-11 px-4 rounded-xl border border-[#e6e1d6] bg-white font-bold text-sm text-[#1a1a1a] flex items-center gap-2 hover:border-[#ccc]">
            <Printer size={16} /> Imprimir
          </button>
        </div>
      </div>

      <Steps order={order} delivery={delivery} />

      <div className={`grid gap-5 ${showMap ? '2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]' : ''}`}>
        <div className="space-y-5 min-w-0">
          <div className="bg-white rounded-2xl shadow-sm p-5">
            <p className="text-xs font-bold uppercase tracking-wider text-[#999] mb-3">Itens</p>
            <div className="space-y-2.5">
              {order.items.map((item, i) => (
                <div key={i} className="flex justify-between gap-3 text-[15px]">
                  <span className="text-[#1a1a1a] min-w-0">
                    <b className="text-[#d90b12]">{item.quantity}×</b> {item.name}
                    <SoldOutButton itemId={(item as any).id} name={item.name} />
                    {!!item.options?.length && (
                      <ul className="mt-0.5 ml-5 text-[13px] text-[#666] list-disc">
                        {item.options.map((o, j) => <li key={j}>{o.group ? <span className="text-[#999]">{o.group}: </span> : null}{o.name}{Number(o.price) > 0 ? ` (+${formatPrice(Number(o.price))})` : ''}</li>)}
                      </ul>
                    )}
                    {item.note && <span className="block ml-5 mt-0.5 text-[13px] font-semibold text-[#b4432d]">Obs.: {item.note}</span>}
                  </span>
                  <span className="text-[#555] shrink-0">{formatPrice(item.price * item.quantity)}</span>
                </div>
              ))}
            </div>
            <div className="border-t border-[#f0ece3] mt-4 pt-3 space-y-1.5 text-[14px] text-[#666]">
              {fee > 0 && <div className="flex justify-between"><span>Subtotal</span><span>{formatPrice(subtotal)}</span></div>}
              {fee > 0 && <div className="flex justify-between"><span>Entrega (cliente)</span><span>{formatPrice(fee)}</span></div>}
              {order.free_shipping != null && !Number(order.courier_fee_total ?? 0) && (
                <p className={`text-xs font-bold ${order.free_shipping ? 'text-[#1b7a3a]' : 'text-[#b4432d]'}`}>{order.free_shipping ? 'Frete grátis: não cobre a entrega' : 'Frete a combinar com o cliente'}</p>
              )}
              <div className="flex justify-between text-[18px] font-black text-[#1a1a1a] pt-1"><span>Total</span><span className="text-[#d90b12]">{formatPrice(order.total)}</span></div>
            </div>
            {order.notes && <p className="mt-3 rounded-xl bg-[#fff8e6] text-[#7a4d00] text-[13px] font-semibold px-3 py-2">Obs. do cliente: {order.notes}</p>}
            {order.client_email && <p className="mt-3 text-xs text-[#aaa]">{order.client_email}</p>}
          </div>
          <OwnCourierButton order={order} delivery={delivery} />
          <OrderCourierBox orderId={order.id} status={order.status} delivery={delivery} onChanged={onDeliveryChange} card />
          {!showMap && actions}
        </div>

        {showMap && (
          <div className="bg-white rounded-2xl shadow-sm p-3 space-y-3 min-w-0 self-start">
            <Suspense fallback={<div className="h-[340px] rounded-2xl bg-[#f0ece3] animate-pulse" />}>
              <DeliveryMap store={store} courier={courierPt} className="h-[340px]" />
            </Suspense>
            <p className="px-1 text-[12px] text-[#888]">
              {courierPt ? '🛵 Posição do entregador ao vivo · 🏪 sua loja' : '🏪 Sua loja · o entregador aparece no mapa quando aceitar a corrida'}
            </p>
            {actions && <div className="px-1 pb-1">{actions}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

/** Nome e localização da loja (para o mapa e a comanda). */
export function useStoreInfo(restaurantId: string) {
  const [store, setStore] = useState<{ lat: number; lng: number } | null>(null);
  const [storeName, setStoreName] = useState<string>();
  useEffect(() => {
    supabase.from('restaurants').select('name, lat, lng').eq('id', restaurantId).maybeSingle().then(({ data, error }) => {
      if (error) {
        void supabase.from('restaurants').select('name').eq('id', restaurantId).maybeSingle().then(r => setStoreName((r.data as any)?.name));
        return;
      }
      const d = data as { name: string; lat: number | null; lng: number | null } | null;
      setStoreName(d?.name);
      setStore(d?.lat != null && d?.lng != null ? { lat: d.lat, lng: d.lng } : null);
    });
  }, [restaurantId]);

  return { store, storeName };
}

/** Painel de pedidos no computador: lista à esquerda, pedido aberto à direita. */
export function OrdersDesk({ restaurantId, orders, history, onUpdateStatus, unread, onChat, acceptMinutes, deliveries, onDeliveryChange }: {
  restaurantId: string; orders: Order[]; history: boolean; onUpdateStatus: (id: string, s: OrderStatus) => Promise<void>;
  unread: Record<string, number>; onChat: (id: string) => void; acceptMinutes: number;
  deliveries: Record<string, Delivery>; onDeliveryChange: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const { store, storeName } = useStoreInfo(restaurantId);
  const now = useNow();
  const own = useOwnCouriers();

  useEffect(() => { setFilter('all'); }, [history]);

  const counts = useMemo(() => ({
    all: orders.length,
    new: orders.filter(o => matches('new', o, deliveries[o.id])).length,
    prep: orders.filter(o => matches('prep', o, deliveries[o.id])).length,
    delivery: orders.filter(o => matches('delivery', o, deliveries[o.id])).length,
  }), [orders, deliveries]);
  const shown = history ? orders : orders.filter(o => matches(filter, o, deliveries[o.id]));
  const current = shown.find(o => o.id === selected) ?? shown[0] ?? null;

  const pills: [Filter, string][] = [['all', 'Todos'], ['new', 'Novos'], ['prep', 'Preparo'], ['delivery', 'Entrega']];

  return (
    <div className="grid grid-cols-[400px_minmax(0,1fr)] min-h-[640px] rounded-2xl border border-[#ece7dc] overflow-hidden bg-[#f7f5f0]">
      {/* Lista */}
      <div className="bg-white border-r border-[#ece7dc] flex flex-col min-h-0">
        {!history && (
          <div className="flex flex-wrap gap-1.5 p-4 border-b border-[#f0ece3]">
            {pills.map(([k, l]) => (
              <button key={k} onClick={() => setFilter(k)}
                className={`h-9 px-3 rounded-full text-[13px] font-bold transition ${filter === k ? 'bg-[#1a1a1a] text-white' : 'bg-[#f3f0ea] text-[#555] hover:bg-[#ebe6dc]'}`}>
                {l} <span className={filter === k ? 'text-white/60' : 'text-[#aaa]'}>{counts[k]}</span>
              </button>
            ))}
          </div>
        )}
        <div className="flex-1 overflow-y-auto max-h-[calc(100vh-220px)]">
          {shown.length === 0 ? (
            <div className="text-center py-16 text-[#bbb]"><Inbox size={34} className="mx-auto mb-2 opacity-50" /><p className="text-sm">Nenhum pedido aqui</p></div>
          ) : shown.map(o => {
            const d = deliveries[o.id];
            const b = rowBadge(o, d);
            const on = current?.id === o.id;
            return (
              <button key={o.id} onClick={() => setSelected(o.id)}
                className={`w-full text-left grid grid-cols-[64px_minmax(0,1fr)_auto] gap-x-3 px-4 py-3.5 border-b border-[#f3f0ea] border-l-4 transition ${on ? 'bg-[#fff8ec] border-l-[#d90b12]' : 'border-l-transparent hover:bg-[#fbfaf7]'}`}>
                <span>
                  <span className="block font-black text-[#d90b12] text-[17px] leading-tight">#{o.order_number}</span>
                  <span className="block text-[12px] text-[#999] mt-0.5 tabular-nums flex items-center gap-1">{o.status === 'pending' && <Clock size={11} />}{history ? hhmm(o.created_at) : ago(o.created_at, now)}</span>
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 font-bold text-[15px] text-[#1a1a1a] truncate">
                    {o.client_name || 'Cliente'}
                    {(unread[o.id] ?? 0) > 0 && <span className="shrink-0 inline-flex items-center gap-0.5 h-5 px-1.5 rounded-full bg-[#ffd000] text-[#1a1a1a] text-[10px] font-black"><MessageCircle size={10} />{unread[o.id]}</span>}
                  </span>
                  <span className="block text-[13px] text-[#777] truncate mt-0.5">{itemsLine(o)}</span>
                  {own?.nameOf(o.id) && <span className="block text-[12px] font-semibold text-[#1b7a3a] truncate mt-0.5">Entregador: {own.nameOf(o.id)}</span>}
                </span>
                <span className="flex flex-col items-end gap-1.5">
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wide ${b.cls}`}>{b.label}</span>
                  <span className="font-bold text-[14px] text-[#1a1a1a]">{formatPrice(o.total)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Pedido aberto */}
      <div className="p-6 min-w-0 overflow-y-auto max-h-[calc(100vh-150px)]">
        {current ? (
          <Detail order={current} delivery={deliveries[current.id]} onUpdateStatus={onUpdateStatus} unread={unread[current.id] ?? 0}
            onChat={() => onChat(current.id)} acceptMinutes={acceptMinutes} onDeliveryChange={onDeliveryChange} store={store} storeName={storeName} />
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-[#bbb] py-24">
            <Clock size={40} className="opacity-40 mb-2" />
            <p className="text-sm">{history ? 'Nenhum pedido no histórico ainda' : 'Nenhum pedido ativo no momento'}</p>
          </div>
        )}
      </div>
    </div>
  );
}
