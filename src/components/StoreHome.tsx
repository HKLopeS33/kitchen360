import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2, Plus } from 'lucide-react';
import { useRestaurantOrders, type Order, type OrderStatus } from '../helpers/useOrders';
import { useStoreDeliveries, type Delivery } from '../helpers/couriers';
import type { Promotion } from '../helpers/usePromotions';
import { isCounter, isPickup, isWhats } from '../helpers/orderKind';
import { formatPrice, useAutoCancelMinutes, useOrderActions } from './orderShared';
import { ago, payLabel, useNow } from './OrdersDesk';
import { StoreOperation } from './StoreOperation';
import type { DashTab } from './StoreSidebar';

const live = (d?: Delivery) => !!d && d.status !== 'cancelled' && d.status !== 'delivered';
const dayKey = (d: Date) => d.toLocaleDateString('en-CA');
const title = 'm-0 text-[19px] font-black tracking-tight text-[#1a1a1a]';


/** Fila: uma linha por pedido, com a ação da etapa. */
function QueueRow({ order, delivery, acceptMinutes, onUpdateStatus }: {
  order: Order; delivery?: Delivery; acceptMinutes: number; onUpdateStatus: (id: string, s: OrderStatus) => Promise<void>;
}) {
  const { next, updating, advance } = useOrderActions(order, delivery, onUpdateStatus);
  const now = useNow(1000);
  const pending = order.status === 'pending';
  const left = Math.max(0, Math.floor((new Date(order.pending_since ?? order.created_at).getTime() + acceptMinutes * 60000 - now) / 1000));
  const items = order.items.map(i => `${i.quantity}× ${i.name}`).join(', ');
  const sub = pending ? `${items} · ${formatPrice(order.total)} · ${payLabel(order)}`
    : delivery?.status === 'picked_up' ? 'Entregador levando ao cliente'
    : order.status === 'ready' ? `Saiu para entrega há ${ago(order.created_at, now)}`
    : `Em preparo · pedido há ${ago(order.created_at, now)}`;
  const label = pending ? 'Aceitar' : order.status === 'ready' ? 'Finalizar' : next === 'delivered' ? 'Entregue' : 'Saiu p/ entrega';
  return (
    <div className={`flex items-center gap-3 p-3 rounded-2xl ${pending ? 'border-2 border-[#f3b4b4] bg-white' : 'bg-[#f7f5f0]'}`}>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-bold text-[#1a1a1a] truncate">#{order.order_number} {order.client_name || 'Cliente'}</p>
        <p className={`text-[12px] truncate ${delivery?.status === 'picked_up' ? 'text-[#1d5fd1] font-semibold' : 'text-[#666]'}`}>{sub}</p>
      </div>
      {pending && <span className={`text-[12px] font-black tabular-nums ${left <= 60 ? 'text-[#d90b12] animate-pulse' : 'text-[#c4080f]'}`}>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>}
      {next && (
        <button type="button" onClick={() => void advance()} disabled={updating}
          className={`shrink-0 h-10 px-3.5 rounded-xl text-white text-[13px] font-extrabold flex items-center gap-1.5 disabled:opacity-50 ${pending ? 'bg-[#1f8a43] hover:bg-[#1a7739]' : order.status === 'ready' ? 'bg-[#1b7a3a] hover:bg-[#166832]' : 'bg-[#d90b12] hover:bg-[#b8070d]'}`}>
          {updating ? <Loader2 size={14} className="animate-spin" /> : pending && <Check size={14} strokeWidth={3} />}{label}
        </button>
      )}
    </div>
  );
}

/** Tela inicial do estabelecimento no computador: blocos com a loja agora. */
export function StoreHome({ restaurantId, ownerName, promotions, onTab }: {
  restaurantId: string; ownerName?: string; promotions: Promotion[]; onTab: (t: DashTab) => void;
}) {
  const { orders, activeOrders, updateStatus } = useRestaurantOrders(restaurantId);
  const { byOrder: deliveries, reload: reloadDeliveries } = useStoreDeliveries(restaurantId);
  const acceptMinutes = useAutoCancelMinutes();
  const now = useNow(60000);

  const stats = useMemo(() => {
    const today = dayKey(new Date(now));
    const todays = orders.filter(o => o.status !== 'cancelled' && dayKey(new Date(o.created_at)) === today);
    const sold = todays.reduce((t, o) => t + Number(o.total), 0);
    const g = { new: 0, prep: 0, route: 0, done: 0 };
    for (const o of activeOrders) {
      if (o.status === 'pending') g.new++;
      else if (!isPickup(o) && (o.status === 'ready' || live(deliveries[o.id]))) g.route++;
      else g.prep++;
    }
    g.done = todays.filter(o => o.status === 'delivered').length;
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(now - (6 - i) * 86400000);
      const k = dayKey(d);
      return { k, label: i === 6 ? 'Hoje' : d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', ''), n: orders.filter(o => o.status !== 'cancelled' && dayKey(new Date(o.created_at)) === k).length };
    });
    const oldest = activeOrders.filter(o => o.status === 'preparing').sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at))[0];
    const ch = { app: 0, whats: 0, counter: 0 };
    for (const o of todays) { if (isCounter(o)) ch.counter++; else if (isWhats(o)) ch.whats++; else ch.app++; }
    const couriers = Object.values(deliveries).filter(d => live(d));
    return { ch, couriersOut: couriers.filter(d => d.status === 'picked_up').length, couriersAll: couriers.length, count: todays.length, sold, avg: todays.length ? sold / todays.length : 0, g, days, max: Math.max(1, ...days.map(d => d.n)), oldest };
  }, [orders, activeOrders, deliveries, now]);

  const rank = (o: Order) => (o.status === 'pending' ? 0 : o.status === 'preparing' ? 1 : 2);
  const queue = [...activeOrders].sort((a, b) => rank(a) - rank(b) || +new Date(a.created_at) - +new Date(b.created_at)).slice(0, 5);
  const oldestMin = stats.oldest ? Math.floor((now - new Date(stats.oldest.created_at).getTime()) / 60000) : 0;
  const activePromos = promotions.filter(p => p.is_active && (!p.ends_at || new Date(p.ends_at).getTime() > now));
  const hour = new Date(now).getHours();
  const hello = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  const first = ownerName?.trim().split(' ')[0];


  return (
    <div className="space-y-5 animate-fade-in-up">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <p className="text-[14px] text-[#666]">{hello}{first ? `, ${first}` : ''}</p>
          <h2 className="text-[30px] leading-tight font-black tracking-tight text-[#1a1a1a]">Como está a loja agora</h2>
        </div>
        <Link to="/balcao" className="h-11 px-5 rounded-full bg-[#1a1a1a] hover:bg-black text-white text-[13px] font-extrabold flex items-center gap-1.5"><Plus size={16} /> Pedido de balcão</Link>
      </div>

      <div className="grid grid-cols-4 gap-3.5">
        {/* Fila de pedidos */}
        <section className="col-span-2 row-span-2 bg-white rounded-3xl p-5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <h3 className={title}>Fila de pedidos</h3>
            <button type="button" onClick={() => onTab('pedidos')} className="text-[13px] font-bold text-[#c4080f] hover:underline">Abrir gestor</button>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {([['Análise', stats.g.new, 'bg-[#fdecec] text-[#c4080f]'], ['Preparo', stats.g.prep, 'bg-[#fff4dc] text-[#8a5000]'], ['Entrega', stats.g.route, 'bg-[#e9f0ff] text-[#1d5fd1]'], ['Finalizados', stats.g.done, 'bg-[#e8f6ec] text-[#1b7a3a]']] as const).map(([l, n, c]) => (
              <button key={l} type="button" onClick={() => onTab('pedidos')} className={`text-left p-2.5 rounded-2xl ${c}`}>
                <span className="block text-[22px] font-black leading-tight">{n}</span>
                <span className="block text-[12px] font-bold">{l}</span>
              </button>
            ))}
          </div>
          {queue.length === 0
            ? <p className="py-8 text-center text-[14px] text-[#888]">Nenhum pedido em andamento agora.</p>
            : queue.map(o => <QueueRow key={o.id} order={o} delivery={deliveries[o.id]} acceptMinutes={acceptMinutes} onUpdateStatus={updateStatus} />)}
          {activeOrders.length > queue.length && <button type="button" onClick={() => onTab('pedidos')} className="text-[13px] font-bold text-[#c4080f] self-start">+ {activeOrders.length - queue.length} pedidos no gestor</button>}
        </section>

        <div className="bg-[#1a1a1a] text-white rounded-3xl p-5">
          <p className="text-[13px] text-white/75">Vendido hoje</p>
          <p className="mt-1 text-[28px] font-black text-[#ffd000] leading-tight">{formatPrice(stats.sold)}</p>
          <p className="mt-1 text-[12px] text-white/75">{stats.count} {stats.count === 1 ? 'pedido' : 'pedidos'} · ticket médio {formatPrice(stats.avg)}</p>
        </div>
        <div className="bg-white rounded-3xl p-5">
          <p className="text-[13px] text-[#666]">Em preparo há mais tempo</p>
          {stats.oldest ? <>
            <p className={`mt-1 text-[28px] font-black leading-tight ${oldestMin >= 40 ? 'text-[#d90b12]' : 'text-[#1a1a1a]'}`}>{oldestMin} min</p>
            <p className="mt-1 text-[12px] text-[#666] truncate">#{stats.oldest.order_number} {stats.oldest.client_name}{oldestMin >= 40 ? ' · atrasando' : ''}</p>
          </> : <p className="mt-1 text-[15px] font-bold text-[#1b7a3a]">Nada esperando</p>}
        </div>


        <div className="bg-white rounded-3xl p-5">
          <p className="text-[13px] text-[#666]">Pedidos de hoje por canal</p>
          <div className="mt-2 space-y-1.5 text-[13px]">
            {([['App PaPum', stats.ch.app, 'bg-[#d90b12]'], ['WhatsApp', stats.ch.whats, 'bg-[#1b7a3a]'], ['Balcão', stats.ch.counter, 'bg-[#1a1a1a]']] as const).map(([l, n, c]) => (
              <div key={l} className="flex items-center gap-2"><span className={`w-2.5 h-2.5 rounded-full ${c}`} /><span className="flex-1 text-[#444]">{l}</span><b className="text-[#1a1a1a]">{n}</b></div>
            ))}
          </div>
        </div>
        <div className="bg-white rounded-3xl p-5">
          <p className="text-[13px] text-[#666]">Entregas com entregador PaPum</p>
          <p className="mt-1 text-[28px] font-black leading-tight text-[#1a1a1a]">{stats.couriersAll}</p>
          <p className="mt-1 text-[12px] font-semibold text-[#1d5fd1]">{stats.couriersOut > 0 ? `${stats.couriersOut} levando ao cliente agora` : stats.couriersAll > 0 ? 'Entregador a caminho da loja' : 'Nenhuma corrida agora'}</p>
        </div>

        <div className="col-span-4 empty:hidden"><StoreOperation restaurantId={restaurantId} orders={activeOrders} deliveries={deliveries} onChanged={reloadDeliveries} onSetup={() => onTab('pedidos')} /></div>

        {/* Pedidos na semana */}
        <section className="col-span-2 bg-white rounded-3xl p-5">
          <div className="flex items-baseline justify-between"><h3 className={title}>Pedidos na semana</h3><span className="text-[12px] text-[#666]">{stats.days.reduce((t, d) => t + d.n, 0)} no total</span></div>
          <div className="mt-4 h-[120px] flex items-end gap-2.5" role="img" aria-label={`Pedidos por dia: ${stats.days.map(d => `${d.label} ${d.n}`).join(', ')}`}>
            {stats.days.map((d, i) => (
              <div key={d.k} className="flex-1 h-full flex flex-col justify-end items-center gap-1">
                <span className="text-[11px] font-bold text-[#555]">{d.n}</span>
                <div className={`w-full rounded-t-lg ${i === 6 ? 'bg-[#d90b12]' : 'bg-[#f3b4b4]'}`} style={{ height: `${Math.max(4, (d.n / stats.max) * 92)}%` }} />
              </div>
            ))}
          </div>
          <div className="flex gap-2.5 mt-1.5">
            {stats.days.map((d, i) => <span key={d.k} className={`flex-1 text-center text-[11px] capitalize ${i === 6 ? 'font-black text-[#c4080f]' : 'text-[#666]'}`}>{d.label}</span>)}
          </div>
        </section>


        {/* Promoções */}
        <section className="col-span-2 bg-[#ffd000] rounded-3xl p-5 flex flex-col gap-2">
          <div className="flex flex-wrap gap-x-2 justify-between"><h3 className={title}>Promoções</h3><button type="button" onClick={() => onTab('promocoes')} className="text-[13px] font-extrabold text-[#1a1a1a] hover:underline">+ Criar</button></div>
          {activePromos.length === 0
            ? <p className="text-[13px] text-[#3a3000]">Nenhuma promoção no ar. Uma oferta no topo da loja ajuda a vender mais.</p>
            : activePromos.slice(0, 3).map(p => (
              <div key={p.id} className="px-3 py-2.5 rounded-xl bg-white">
                <p className="text-[14px] font-bold text-[#1a1a1a] truncate">{p.title}</p>
                <p className="text-[12px] text-[#444] truncate">{p.promo_price != null ? formatPrice(Number(p.promo_price)) : p.badge ?? 'Ativa'}{p.ends_at ? ` · até ${new Date(p.ends_at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}` : ''}</p>
              </div>
            ))}
        </section>
      </div>
    </div>
  );
}
