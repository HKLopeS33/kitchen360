import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Check, Inbox, Loader2, MapPin, MessageCircle, Printer, Store, X } from 'lucide-react';
import type { Order, OrderStatus } from '../helpers/useOrders';
import type { Delivery } from '../helpers/couriers';
import { printOrder } from '../helpers/desktop';
import { isCounter, isPickup, isWhats } from '../helpers/orderKind';
import { useOwnCouriers } from './OwnCouriers';
import { formatPrice, useOrderActions } from './orderShared';
import { Detail, useStoreInfo, useNow, ago, payLabel } from './OrdersDesk';

type Col = 'new' | 'prep' | 'route' | 'done';

const COLS: { key: Col; title: string; head: string; text: string; dot: string }[] = [
  { key: 'new', title: 'Em análise', head: 'bg-[#fdecec] border-[#f3b4b4]', text: 'text-[#c4080f]', dot: 'bg-[#d90b12]' },
  { key: 'prep', title: 'Em preparo', head: 'bg-[#fff4dc] border-[#f6dc9c]', text: 'text-[#a35f00]', dot: 'bg-[#e8930c]' },
  { key: 'route', title: 'Em entrega', head: 'bg-[#e9f0ff] border-[#c3d5fb]', text: 'text-[#1d5fd1]', dot: 'bg-[#1d5fd1]' },
  { key: 'done', title: 'Finalizados hoje', head: 'bg-[#e8f6ec] border-[#bfe5c9]', text: 'text-[#1b7a3a]', dot: 'bg-[#1b7a3a]' },
];

const live = (d?: Delivery) => !!d && d.status !== 'cancelled' && d.status !== 'delivered';
function colOf(o: Order, d?: Delivery): Col {
  if (o.status === 'delivered') return 'done';
  if (o.status === 'pending' || o.status === 'awaiting_payment') return 'new';
  if (!isPickup(o) && (o.status === 'ready' || live(d))) return 'route';
  return 'prep';
}

function sourceChip(o: Order) {
  if (isCounter(o)) return { label: isPickup(o) ? 'Balcão' : 'Balcão · entrega', cls: 'bg-[#f1efe9] text-[#444]' };
  if (isWhats(o)) return { label: 'WhatsApp', cls: 'bg-[#e6f6ea] text-[#14532d]' };
  return { label: 'App', cls: 'bg-[#fdecec] text-[#c4080f]' };
}

function courierLine(o: Order, d: Delivery | undefined, own: string | null | undefined) {
  if (d?.status === 'searching') return 'Procurando entregador';
  if (d?.status === 'accepted') return 'Entregador indo à loja';
  if (d?.status === 'picked_up') return 'Entregador levando';
  if (o.status === 'ready') return own ? `Saiu com ${own}` : 'Saiu para entrega';
  return own ? `Entregador: ${own}` : null;
}

/** "Agora", "Há 12 min" ou "Desde 14:30". */
function since(d: string, now: number) {
  const a = ago(d, now);
  return a === 'agora' ? 'Agora' : a.endsWith('min') ? `Há ${a}` : `Desde ${a}`;
}

function Countdown({ since, minutes }: { since: string; minutes: number }) {
  const now = useNow(1000);
  const left = Math.max(0, Math.floor((new Date(since).getTime() + minutes * 60000 - now) / 1000));
  return (
    <span title="Tempo para aceitar" className={`shrink-0 whitespace-nowrap px-2 py-0.5 rounded-full text-[11px] font-black tabular-nums ${left <= 60 ? 'bg-[#d90b12] text-white animate-pulse' : 'bg-[#fff3cc] text-[#7a4d00]'}`}>
      {left > 0 ? `⏱ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Esgotado'}
    </span>
  );
}

function BoardCard({ order, delivery, unread, acceptMinutes, storeName, onUpdateStatus, onOpen }: {
  order: Order; delivery?: Delivery; unread: number; acceptMinutes: number; storeName?: string;
  onUpdateStatus: (id: string, s: OrderStatus) => Promise<void>; onOpen: () => void;
}) {
  const { next, updating, advance, cancel, canCancel } = useOrderActions(order, delivery, onUpdateStatus);
  const now = useNow();
  const own = useOwnCouriers()?.nameOf(order.id);
  const pending = order.status === 'pending';
  const done = order.status === 'delivered';
  const chip = sourceChip(order);
  const courier = courierLine(order, delivery, own);
  const where = isPickup(order) ? 'Retirada no balcão' : order.delivery_address;

  return (
    <div className={`rounded-2xl bg-white shadow-[0_1px_3px_rgba(0,0,0,0.06)] border transition hover:shadow-md ${pending ? 'border-[#f3b4b4] ring-2 ring-[#d90b12]/15' : 'border-[#ece7dc]'} ${done ? 'opacity-80' : ''}`}>
      <button type="button" onClick={onOpen} className="w-full text-left px-3.5 pt-3.5">
        <div className="flex items-start justify-between gap-2">
          <span className="font-black text-[#1a1a1a] text-[20px] leading-none">#{order.order_number}</span>
          <span className="flex items-center gap-1.5">
            {unread > 0 && <span className="inline-flex items-center gap-0.5 h-5 px-1.5 rounded-full bg-[#ffd000] text-[#1a1a1a] text-[10px] font-black"><MessageCircle size={10} />{unread}</span>}
            <span className={`h-5 px-2 rounded-full text-[10px] font-black uppercase tracking-wide inline-flex items-center ${chip.cls}`}>{chip.label}</span>
          </span>
        </div>
        <p className={`mt-1 text-[12px] font-semibold tabular-nums ${pending ? 'text-[#d90b12]' : 'text-[#999]'}`}>
          {done ? `Entregue · pedido às ${new Date(order.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : since(order.created_at, now)}
        </p>
        <p className="mt-2 font-bold text-[15px] text-[#1a1a1a] truncate">{order.client_name || 'Cliente'}</p>
        <p className="text-[12px] text-[#888] truncate flex items-center gap-1">
          {isPickup(order) ? <Store size={12} className="shrink-0" /> : <MapPin size={12} className="shrink-0" />}{where}
        </p>
        <p className="mt-1.5 text-[13px] text-[#555] line-clamp-2">{order.items.map(i => `${i.quantity}× ${i.name}`).join(', ')}</p>
        {order.notes && <p className="mt-1.5 text-[12px] font-semibold text-[#7a4d00] truncate">Obs.: {order.notes}</p>}
        {courier && <p className="mt-1.5 text-[12px] font-bold text-[#1d5fd1] truncate">{courier}</p>}
        <div className="mt-3 flex items-end justify-between gap-2">
          <span>
            <span className="block font-black text-[17px] text-[#1a1a1a] leading-tight">{formatPrice(order.total)}</span>
            <span className={`block text-[11px] font-semibold ${order.payment_status === 'approved' ? 'text-[#1b7a3a]' : 'text-[#b86e00]'}`}>{payLabel(order)}</span>
          </span>
          {pending && <Countdown since={order.pending_since ?? order.created_at} minutes={acceptMinutes} />}
        </div>
      </button>

      <div className="flex items-center gap-1.5 px-3 pb-3 pt-3">
        {!pending && <button type="button" aria-label="Imprimir" title="Imprimir comanda"
          onClick={() => printOrder(order, storeName).then(r => { if (!r.ok) toast.error(r.error ?? 'Não imprimiu.'); })}
          className="w-9 h-9 rounded-xl border border-[#e6e1d6] text-[#666] hover:text-[#1a1a1a] hover:border-[#ccc] flex items-center justify-center shrink-0">
          <Printer size={15} />
        </button>}
        {canCancel && (
          <button type="button" onClick={() => void cancel()} disabled={updating} aria-label={pending ? 'Recusar' : 'Cancelar pedido'} title={pending ? 'Recusar' : 'Cancelar pedido'}
            className={`h-9 rounded-xl border border-[#f3b4b4] text-[#d90b12] text-[13px] font-bold hover:bg-[#fdecec] disabled:opacity-50 shrink-0 flex items-center justify-center ${pending ? 'px-3' : 'w-9'}`}>
            {pending ? 'Recusar' : <X size={15} />}
          </button>
        )}
        {next && (
          <button type="button" onClick={() => void advance()} disabled={updating}
            className={`flex-1 min-w-0 h-9 px-2 rounded-xl text-white text-[13px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 active:scale-[0.98] transition ${pending ? 'bg-[#2e9e4f] hover:bg-[#278a44]' : order.status === 'ready' ? 'bg-[#1b7a3a] hover:bg-[#166832]' : 'bg-[#d90b12] hover:bg-[#b8070d]'}`}>
            {updating ? <Loader2 size={14} className="animate-spin" /> : pending && <Check size={15} strokeWidth={3} />}
            <span className="truncate">{pending ? 'Aceitar' : order.status === 'ready' ? 'Finalizar' : next === 'delivered' ? 'Entregue' : 'Saiu p/ entrega'}</span>
          </button>
        )}
        {!next && !canCancel && !done && <button type="button" onClick={onOpen} className="flex-1 h-9 rounded-xl bg-[#e9f0ff] text-[#1d5fd1] text-[13px] font-bold">Acompanhar</button>}
      </div>
    </div>
  );
}

/** Painel de pedidos no computador: colunas por etapa, como um quadro. */
export function OrdersBoard({ restaurantId, orders, doneToday, onUpdateStatus, unread, onChat, acceptMinutes, deliveries, onDeliveryChange }: {
  restaurantId: string; orders: Order[]; doneToday: Order[]; onUpdateStatus: (id: string, s: OrderStatus) => Promise<void>;
  unread: Record<string, number>; onChat: (id: string) => void; acceptMinutes: number;
  deliveries: Record<string, Delivery>; onDeliveryChange: () => void;
}) {
  const { store, storeName } = useStoreInfo(restaurantId);
  const [openId, setOpenId] = useState<string | null>(null);

  const groups = useMemo(() => {
    const g: Record<Col, Order[]> = { new: [], prep: [], route: [], done: [] };
    for (const o of [...orders, ...doneToday]) g[colOf(o, deliveries[o.id])].push(o);
    const t = (o: Order) => +new Date(o.pending_since ?? o.created_at);
    g.new.sort((a, b) => t(a) - t(b)); // o mais antigo (mais urgente) no topo
    g.prep.sort((a, b) => t(a) - t(b));
    g.route.sort((a, b) => t(a) - t(b));
    g.done.sort((a, b) => t(b) - t(a));
    return g;
  }, [orders, doneToday, deliveries]);

  const opened = [...orders, ...doneToday].find(o => o.id === openId) ?? null;
  const now = useNow(60000);
  const kpi = useMemo(() => {
    const today = new Date(now).toDateString();
    const todays = [...orders, ...doneToday].filter(o => o.status !== 'cancelled' && new Date(o.created_at).toDateString() === today);
    const sold = todays.reduce((t, o) => t + Number(o.total), 0);
    const oldest = orders.filter(o => o.status === 'preparing').sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at))[0];
    return { count: todays.length, sold, avg: todays.length ? sold / todays.length : 0, oldest, oldestMin: oldest ? Math.floor((now - new Date(oldest.created_at).getTime()) / 60000) : 0 };
  }, [orders, doneToday, now]);

  useEffect(() => {
    if (!opened) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenId(null); };
    window.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [opened]);

  return (
    <>
      <div className="grid grid-cols-4 gap-3 mb-4">
        <div className="rounded-3xl bg-[#1a1a1a] px-5 py-4"><p className="text-[13px] text-white/75">Vendido hoje</p><p className="text-[26px] font-black text-[#ffd000] leading-tight">{formatPrice(kpi.sold)}</p></div>
        <div className="rounded-3xl bg-[#f7f5f0] px-5 py-4"><p className="text-[13px] text-[#666]">Pedidos hoje</p><p className="text-[26px] font-black text-[#1a1a1a] leading-tight">{kpi.count}</p></div>
        <div className="rounded-3xl bg-[#f7f5f0] px-5 py-4"><p className="text-[13px] text-[#666]">Ticket médio</p><p className="text-[26px] font-black text-[#1a1a1a] leading-tight">{formatPrice(kpi.avg)}</p></div>
        <div className="rounded-3xl bg-[#f7f5f0] px-5 py-4 min-w-0"><p className="text-[13px] text-[#666]">Em preparo há mais tempo</p>
          {kpi.oldest
            ? <p className={`text-[26px] font-black leading-tight ${kpi.oldestMin >= 40 ? 'text-[#d90b12]' : 'text-[#1a1a1a]'}`}>{kpi.oldestMin} min <span className="text-[13px] font-semibold text-[#666]">#{kpi.oldest.order_number}</span></p>
            : <p className="text-[17px] font-bold text-[#1b7a3a] mt-1">Nada esperando</p>}
        </div>
      </div>
      <div className="grid grid-cols-4 gap-3 items-start">
        {COLS.map(c => {
          const list = groups[c.key];
          const sum = list.filter(o => o.status !== 'cancelled').reduce((t, o) => t + Number(o.total), 0);
          return (
            <section key={c.key} className="min-w-0 rounded-2xl bg-[#f7f5f0] p-2">
              <header className={`rounded-xl border px-4 py-3 ${c.head}`}>
                <h3 className={`flex items-center gap-2 text-[17px] font-black ${c.text}`}>
                  {c.title}
                  <span className={`min-w-[22px] h-[22px] px-1.5 rounded-full text-white text-[12px] font-black inline-flex items-center justify-center ${c.dot}`}>{list.length}</span>
                </h3>
                <p className={`mt-0.5 text-[13px] font-bold ${c.text} opacity-80`}>{formatPrice(sum)}</p>
              </header>
              <div className="mt-2.5 space-y-2.5 max-h-[calc(100vh-280px)] min-h-[160px] overflow-y-auto overflow-x-hidden pr-0.5">
                {list.length === 0 ? (
                  <div className="rounded-2xl border-2 border-dashed border-[#e3ded3] py-10 text-center text-[#bbb]">
                    <Inbox size={26} className="mx-auto mb-1 opacity-60" />
                    <p className="text-[13px]">Nenhum pedido</p>
                  </div>
                ) : list.map(o => (
                  <BoardCard key={o.id} order={o} delivery={deliveries[o.id]} unread={unread[o.id] ?? 0} acceptMinutes={acceptMinutes}
                    storeName={storeName} onUpdateStatus={onUpdateStatus} onOpen={() => setOpenId(o.id)} />
                ))}
              </div>
            </section>
          );
        })}
      </div>

      {opened && (
        <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
          <button type="button" aria-label="Fechar" onClick={() => setOpenId(null)} className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" />
          <div className="relative w-full max-w-[720px] h-full bg-[#f7f5f0] shadow-2xl overflow-y-auto animate-fade-in-up">
            <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-[#ece7dc] px-5 py-3 flex items-center justify-between">
              <span className="font-bold text-[#1a1a1a]">Pedido #{opened.order_number}</span>
              <button type="button" onClick={() => setOpenId(null)} aria-label="Fechar" className="w-10 h-10 rounded-full hover:bg-[#f3f0ea] flex items-center justify-center"><X size={20} /></button>
            </div>
            <div className="p-6">
              <Detail order={opened} delivery={deliveries[opened.id]} onUpdateStatus={onUpdateStatus} unread={unread[opened.id] ?? 0}
                onChat={() => onChat(opened.id)} acceptMinutes={acceptMinutes} onDeliveryChange={onDeliveryChange} store={store} storeName={storeName} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

