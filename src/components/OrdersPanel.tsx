import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Clock, CheckCircle, XCircle, ChevronDown, ChevronUp, Package, History, MessageCircle, Plus } from 'lucide-react';
import { useRestaurantOrders, type Order, type OrderStatus } from '../helpers/useOrders';
import { OrderChat, chatOpen } from './OrderChat';
import { useUnreadChats } from '../helpers/useOrderChat';
import { SoldOutButton, useAutoCancelMinutes, AcceptCountdown, STATUS_LABELS, STATUS_COLORS, nextLabel, formatPrice, useOrderActions } from './orderShared';
import { CourierAllowedContext, CourierLockedCard, CourierStoreCard, DeliveryBadge, OrderCourierBox, useCourierAccess } from './CourierStore';
import { useStoreDeliveries, type Delivery } from '../helpers/couriers';
import { OrdersDesk, payLabel } from './OrdersDesk';
import { CashBox } from './Cash';
import { isCounter, isPickup, isWhats, methodLabel, orderDiscount, paysOnDelivery } from '../helpers/orderKind';
import { OrdersMobile } from './OrdersMobile';
import { OrdersBoard } from './OrdersBoard';
import { StoreOperation } from './StoreOperation';
import { OrdersHistoryFilter, useOrdersHistory } from './OrdersHistory';
import { DesktopPrintStatus } from './DesktopPrinting';
import { OwnCourierButton, OwnCouriersCard, OwnCouriersProvider } from './OwnCouriers';
import { cancelReasonText } from './CancelReasonDialog';

/** Computador (tela larga): painel lista + detalhe. Celular/tablet: cards. */
function useIsDesktop() {
  const q = '(min-width: 1280px)';
  const [on, setOn] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const f = () => setOn(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return on;
}

function formatDate(d: string) {
  return new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function OrderCard({ order, onUpdateStatus, unread, onChat, acceptMinutes, delivery, onDeliveryChange }: {
  order: Order; onUpdateStatus: (id: string, s: OrderStatus) => Promise<void>; unread: number; onChat: () => void; acceptMinutes: number;
  delivery?: Delivery; onDeliveryChange: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { next, updating, advance: handleAdvance, cancel: handleCancel } = useOrderActions(order, delivery, onUpdateStatus);

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden card-hover animate-fade-in-up">
      {order.status === 'pending' && <AcceptCountdown since={order.pending_since ?? order.created_at} minutes={acceptMinutes} cash={paysOnDelivery(order)} />}
      {order.status === 'cancelled' && order.cancel_reason && (
        <div className="px-4 py-2 text-xs font-semibold bg-gray-100 text-[#555]">
          {order.cancel_reason === 'auto_timeout' ? 'Cancelado automaticamente: não foi aceito a tempo' : `Motivo do cancelamento: ${cancelReasonText(order.cancel_reason)}`}{order.refund_status === 'refunded' ? ' · valor estornado' : order.refund_status === 'failed' ? ' · estorno pendente' : ''}.
        </div>
      )}
      {/* Header do card */}
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        className="w-full flex items-center justify-between p-4 hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-black text-[#d90b12] text-lg shrink-0">#{order.order_number}</span>
          {unread > 0 && (
            <span className="shrink-0 inline-flex items-center gap-1 h-6 px-2 rounded-full bg-[#ffd000] text-[#1a1a1a] text-[11px] font-black animate-pulse">
              <MessageCircle size={12} /> {unread}
            </span>
          )}
          <div className="min-w-0 text-left">
            <p className="font-semibold text-sm text-[#1a1a1a] truncate">{order.client_name}</p>
            <p className="text-xs text-[#767676]">{formatDate(order.created_at)}</p>
            <p className="text-xs font-semibold text-[#555]">{methodLabel(order)}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <DeliveryBadge delivery={delivery} />
          <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${STATUS_COLORS[order.status]}`}>
            {STATUS_LABELS[order.status]}
          </span>
          <span className="font-bold text-sm text-[#d90b12]">{formatPrice(order.total)}</span>
          {expanded ? <ChevronUp size={16} className="text-[#aaa]" /> : <ChevronDown size={16} className="text-[#aaa]" />}
        </div>
      </button>

      {/* Detalhes expandíveis */}
      {expanded && (
        <div className="border-t border-gray-100 p-4 space-y-4">
          {/* Itens */}
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#aaa] mb-2">Itens do pedido</p>
            <div className="space-y-1.5">
              {order.items.map((item, i) => (
                <div key={i} className="flex justify-between gap-3 text-sm">
                  <span className="text-[#444] min-w-0">
                    <span className="font-bold text-[#d90b12]">{item.quantity}×</span> {item.name}
                    <SoldOutButton itemId={(item as any).id} name={item.name} />
                    {!!item.options?.length && (
                      <ul className="mt-0.5 ml-5 text-xs text-[#666] list-disc">
                        {item.options.map((o, j) => <li key={j}>{o.group ? <span className="text-[#999]">{o.group}: </span> : null}{o.name}{Number(o.price) > 0 ? ` (+${formatPrice(Number(o.price))})` : ''}</li>)}
                      </ul>
                    )}
                    {item.note && <span className="block ml-5 mt-0.5 text-xs font-semibold text-[#b4432d]">Obs.: {item.note}</span>}
                  </span>
                  <span className="text-[#666] shrink-0">{formatPrice(item.price * item.quantity)}</span>
                </div>
              ))}
            </div>
            {orderDiscount(order) > 0 && <div className="mt-2 flex justify-between text-sm text-[#555]"><span>Desconto</span><span>− {formatPrice(orderDiscount(order))}</span></div>}
            <div className="border-t border-gray-100 mt-2 pt-2 flex justify-between font-bold text-sm">
              <span>Total</span>
              <span className="text-[#d90b12]">{formatPrice(order.total)}</span>
            </div>
          </div>

          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#aaa] mb-1">Pagamento</p>
            <p className="text-sm text-[#555]">{payLabel(order)}</p>
          </div>

          <CashBox order={order} />

          {/* Entrega */}
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#aaa] mb-1">Entrega</p>
            <p className="text-sm text-[#555]">{order.delivery_address}</p>
            {Number(order.delivery_fee ?? 0) > 0 && <p className="text-xs font-bold mt-1 text-[#1b7a3a]">Cliente pagou {formatPrice(Number(order.delivery_fee))} de entrega{paysOnDelivery(order) ? '' : ' (Entregador PaPum)'}</p>}
            {order.free_shipping != null && !Number(order.courier_fee_total ?? 0) && !Number(order.delivery_fee ?? 0) && (
              <p className={`text-xs font-bold mt-1 ${order.free_shipping ? 'text-[#1b7a3a]' : 'text-[#b4432d]'}`}>
                {order.free_shipping ? 'Frete grátis: não cobre a entrega' : 'Frete a combinar com o cliente'}
              </p>
            )}
            {order.notes && (
              <p className="text-xs text-[#888] mt-1 italic">Obs: {order.notes}</p>
            )}
          </div>

          {/* Cliente */}
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#aaa] mb-1">Cliente</p>
            <p className="text-sm text-[#555]">{order.client_name}</p>
            <p className="text-xs text-[#767676]">{isWhats(order) ? 'Pedido pelo WhatsApp' : order.client_email || 'Pedido sem cadastro'}</p>
          </div>

          {!isPickup(order) && <OwnCourierButton order={order} delivery={delivery} />}
          {!isCounter(order) && !paysOnDelivery(order) && <OrderCourierBox orderId={order.id} status={order.status} delivery={delivery} onChanged={onDeliveryChange} />}

          {/* Chat com o cliente */}
          {!isCounter(order) && <button onClick={onChat}
            className="w-full flex items-center justify-center gap-2 border-2 border-[#f5dc9a] bg-[#fff9e6] text-[#7a4d00] text-sm font-semibold py-2.5 rounded-xl hover:bg-[#fff3cc] transition-colors">
            <MessageCircle size={16} />
            {isWhats(order) ? 'Abrir conversa no WhatsApp' : chatOpen(order.status, order.created_at) ? 'Conversar com o cliente' : 'Ver conversa'}
            {unread > 0 && <span className="ml-1 min-w-[20px] h-5 px-1.5 rounded-full bg-[#d90b12] text-white text-[11px] font-black flex items-center justify-center">{unread}</span>}
          </button>}

          {/* Ações */}
          {(next || order.status === 'pending' || order.status === 'preparing') && (
            <div className="flex gap-2 pt-1">
              {next && (
                <button
                  onClick={handleAdvance}
                  disabled={updating}
                  className="flex-1 flex items-center justify-center gap-2 bg-gradient-to-b from-[#c4080f] to-[#d90b12] text-white text-sm font-semibold py-2.5 rounded-xl shadow-[0_2px_10px_rgba(217,11,18,0.25)] hover:brightness-110 active:scale-[0.98] transition-all disabled:opacity-50"
                >
                  <CheckCircle size={16} />
                  {nextLabel(order)}
                </button>
              )}
              {['pending', 'preparing'].includes(order.status) && (
                <button
                  onClick={handleCancel}
                  disabled={updating}
                  className="flex items-center justify-center gap-1.5 border-2 border-red-200 text-red-500 text-sm font-semibold px-4 py-2.5 rounded-xl hover:bg-red-50 transition-colors disabled:opacity-50"
                >
                  <XCircle size={16} /> Cancelar
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface OrdersPanelProps {
  restaurantId: string;
}

export function OrdersPanel({ restaurantId }: OrdersPanelProps) {
  const { orders, activeOrders, historyOrders, isLoading, updateStatus } = useRestaurantOrders(restaurantId);
  const [tab, setTab] = useState<'active' | 'history'>('active');
  const history = useOrdersHistory(restaurantId, orders, historyOrders);
  const findOrder = (id: string | null) => orders.find(o => o.id === id) ?? history.shown.find(o => o.id === id) ?? null;
  const { unread, refresh: refreshUnread } = useUnreadChats('restaurant', restaurantId);
  const acceptMinutes = useAutoCancelMinutes();
  const [searchParams, setSearchParams] = useSearchParams();
  const [chatOrderId, setChatOrderId] = useState<string | null>(searchParams.get('chat'));
  const navigate = useNavigate();
  // Pedido do WhatsApp: a conversa é a do WhatsApp, não o chat do app.
  const openChat = (id: string) => {
    const o = findOrder(id);
    if (o && isWhats(o)) navigate(o.wa_conversation_id ? `/conversas?c=${o.wa_conversation_id}` : '/conversas');
    else setChatOrderId(id);
  };
  const chatOrder = findOrder(chatOrderId);
  // Aviso de mensagem (sino/celular) abre direto a conversa: /meu-restaurante?chat=<pedido>
  useEffect(() => {
    const c = searchParams.get('chat');
    if (c) setChatOrderId(c);
  }, [searchParams]);
  const closeChat = () => {
    setChatOrderId(null);
    if (searchParams.has('chat')) { searchParams.delete('chat'); setSearchParams(searchParams, { replace: true }); }
    void refreshUnread();
  };
  const totalUnread = Object.values(unread).reduce((a, b) => a + b, 0);
  const { byOrder: deliveries, reload: reloadDeliveries } = useStoreDeliveries(restaurantId);
  const desktop = useIsDesktop();
  const today = new Date().toDateString();
  const doneToday = historyOrders.filter(o => o.status === 'delivered' && new Date(o.created_at).toDateString() === today);
  const { info: courierAccess, reload: reloadCourierAccess } = useCourierAccess(restaurantId);
  const courierAllowed = !!courierAccess && courierAccess.access !== 'off';

  return (
    <CourierAllowedContext.Provider value={courierAllowed}>
    <OwnCouriersProvider restaurantId={restaurantId}>
    <div className="bg-white rounded-2xl shadow-sm p-6 xl:p-5 mt-5 xl:mt-0 animate-fade-in-up">
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <h2 className="font-bold text-[#1a1a1a] flex items-center gap-2">
          <Package size={18} className="text-[#e8590c]" /> Pedidos
          {totalUnread > 0 && (
            <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-[#ffd000] text-[#1a1a1a] text-[11px] font-black">
              <MessageCircle size={12} /> {totalUnread} {totalUnread === 1 ? 'mensagem' : 'mensagens'}
            </span>
          )}
        </h2>
        <div className="flex bg-gray-100 rounded-xl p-1 gap-1">
          <button
            onClick={() => setTab('active')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              tab === 'active' ? 'bg-white text-[#d90b12] shadow-sm' : 'text-[#777] hover:text-[#333]'
            }`}
          >
            <Clock size={13} />
            Ativos
            {activeOrders.length > 0 && (
              <span className="bg-[#d90b12] text-white rounded-full w-4 h-4 flex items-center justify-center text-[10px] font-black">
                {activeOrders.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setTab('history')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              tab === 'history' ? 'bg-white text-[#d90b12] shadow-sm' : 'text-[#777] hover:text-[#333]'
            }`}
          >
            <History size={13} />
            Histórico
          </button>
        </div>
      </div>

      <Link to="/balcao" className="flex items-center justify-center gap-2 w-full sm:w-auto sm:inline-flex h-12 px-5 mb-5 rounded-2xl bg-[#1a1a1a] hover:bg-black text-white font-bold text-[15px]">
        <Plus size={18} /> Pedido de balcão
      </Link>
      <DesktopPrintStatus />
      <OwnCouriersCard restaurantId={restaurantId} ordersKey={orders.slice(0, 200).map(o => o.status[0]).join('')} />

      {!desktop && courierAllowed && <StoreOperation collapsible restaurantId={restaurantId} orders={activeOrders} deliveries={deliveries} onChanged={reloadDeliveries} />}
      {courierAccess && (courierAllowed
        ? <CourierStoreCard restaurantId={restaurantId} />
        : <CourierLockedCard restaurantId={restaurantId} info={courierAccess} onChanged={reloadCourierAccess} />)}

      {tab === 'history' && !isLoading && <OrdersHistoryFilter h={history} restaurantId={restaurantId} />}

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2].map(i => <div key={i} className="skeleton h-16" />)}
        </div>
      ) : desktop && tab === 'active' ? (
        <OrdersBoard restaurantId={restaurantId} orders={activeOrders} doneToday={doneToday}
          onUpdateStatus={updateStatus} unread={unread} onChat={openChat} acceptMinutes={acceptMinutes}
          deliveries={deliveries} onDeliveryChange={reloadDeliveries} />
      ) : desktop ? (
        <OrdersDesk restaurantId={restaurantId} orders={tab === 'active' ? activeOrders : history.shown} history={tab === 'history'} dated={tab === 'history' && !history.day}
          onUpdateStatus={updateStatus} unread={unread} onChat={openChat} acceptMinutes={acceptMinutes}
          deliveries={deliveries} onDeliveryChange={reloadDeliveries} />
      ) : tab === 'active' ? (
        activeOrders.length > 0 ? (
          <OrdersMobile restaurantId={restaurantId} orders={activeOrders} onUpdateStatus={updateStatus} unread={unread}
            onChat={openChat} acceptMinutes={acceptMinutes} deliveries={deliveries} onDeliveryChange={reloadDeliveries} />
        ) : (
          <div className="text-center py-10 text-[#bbb]">
            <Clock size={36} className="mx-auto mb-2 opacity-40" />
            <p className="text-sm">Nenhum pedido ativo no momento</p>
          </div>
        )
      ) : (
        history.shown.length === 0 ? (
          <div className="text-center py-10 text-[#bbb]">
            <History size={36} className="mx-auto mb-2 opacity-40" />
            <p className="text-sm">Nenhum pedido finalizado nesse período</p>
          </div>
        ) : (
          <div className="space-y-3">
            {history.shown.map(order => (
              <OrderCard key={order.id} order={order} onUpdateStatus={updateStatus} unread={unread[order.id] ?? 0} onChat={() => openChat(order.id)} acceptMinutes={acceptMinutes} delivery={deliveries[order.id]} onDeliveryChange={reloadDeliveries} />
            ))}
          </div>
        )
      )}

      {chatOrder && (
        <OrderChat
          orderId={chatOrder.id}
          orderNumber={chatOrder.order_number}
          myRole="restaurant"
          title={chatOrder.client_name || 'Cliente'}
          subtitle={`Pedido #${chatOrder.order_number} · ${chatOrder.delivery_address}`}
          closed={!chatOpen(chatOrder.status, chatOrder.created_at)}
          onClose={closeChat}
        />
      )}
    </div>
    </OwnCouriersProvider>
    </CourierAllowedContext.Provider>
  );
}
