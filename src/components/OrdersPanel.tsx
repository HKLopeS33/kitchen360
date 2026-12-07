import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Clock, CheckCircle, XCircle, ChevronDown, ChevronUp, Package, History, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useRestaurantOrders, type Order, type OrderStatus } from '../helpers/useOrders';
import { OrderChat, chatOpen } from './OrderChat';
import { useUnreadChats } from '../helpers/useOrderChat';
import { supabase } from '../lib/supabase';
import { CourierStoreCard, DeliveryBadge, OrderCourierBox } from './CourierStore';
import { useStoreDeliveries, type Delivery } from '../helpers/couriers';

/** Esgota (ou volta a vender) um item do cardápio direto do pedido. */
function SoldOutButton({ itemId, name }: { itemId?: string; name: string }) {
  const [off, setOff] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!itemId) return null;
  async function toggle() {
    setBusy(true);
    const { error } = await supabase.from('menu_items').update({ available: off }).eq('id', itemId);
    setBusy(false);
    if (error) { toast.error('Não foi possível alterar o item.'); return; }
    toast.success(off ? `"${name}" voltou ao cardápio.` : `"${name}" marcado como esgotado. Não aparece mais para novos pedidos.`);
    setOff(!off);
  }
  return (
    <button type="button" onClick={toggle} disabled={busy}
      className={`ml-2 align-middle text-[10px] font-bold uppercase rounded-full px-2 py-0.5 border disabled:opacity-50 ${off ? 'border-green-300 text-green-700 bg-green-50' : 'border-gray-200 text-[#999] hover:border-red-300 hover:text-red-600'}`}>
      {off ? 'Voltar a vender' : 'Esgotou'}
    </button>
  );
}

/** Tempo para aceitar o pedido antes do cancelamento automático. */
function useAutoCancelMinutes() {
  const [min, setMin] = useState(5);
  useEffect(() => {
    void supabase.from('app_settings').select('value').eq('key', 'auto_cancel_minutes').maybeSingle()
      .then(({ data }) => { const n = Number(data?.value); if (n > 0) setMin(n); });
  }, []);
  return min;
}

/** "Aceite em 3:42" — conta regressiva até o cancelamento automático. */
function AcceptCountdown({ since, minutes }: { since: string; minutes: number }) {
  const deadline = new Date(since).getTime() + minutes * 60 * 1000;
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const left = Math.max(0, Math.floor((deadline - now) / 1000));
  const mm = Math.floor(left / 60), ss = String(left % 60).padStart(2, '0');
  const urgent = left <= 60;
  return (
    <div className={`flex items-center gap-2 px-4 py-2 text-xs font-semibold ${urgent ? 'bg-[#d90b12] text-white animate-pulse' : 'bg-[#fff3cc] text-[#7a4d00]'}`}>
      <Clock size={13} />
      {left > 0
        ? <span>Aceite em <b className="tabular-nums">{mm}:{ss}</b> — depois disso o pedido é cancelado, estornado e a loja fecha.</span>
        : <span>Tempo esgotado: o pedido será cancelado automaticamente.</span>}
    </div>
  );
}

const STATUS_LABELS: Record<OrderStatus, string> = {
  awaiting_payment: 'Aguardando pagamento',
  pending:   'Aguardando',
  preparing: 'Preparando',
  ready:     'Saiu p/ entrega',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
};

const STATUS_COLORS: Record<OrderStatus, string> = {
  awaiting_payment: 'bg-orange-50 text-orange-600 border-orange-200',
  pending:   'bg-yellow-50 text-yellow-700 border-yellow-200',
  preparing: 'bg-blue-50 text-blue-700 border-blue-200',
  ready:     'bg-[#e6f6ea] text-[#1b7a3a] border-[#bfe5c9]',
  delivered: 'bg-gray-50 text-gray-500 border-gray-200',
  cancelled: 'bg-red-50 text-red-600 border-red-200',
};

const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  pending:   'preparing',
  preparing: 'ready',
  ready:     'delivered',
};

const NEXT_LABEL: Partial<Record<OrderStatus, string>> = {
  pending:   'Iniciar preparo',
  preparing: 'Saiu para entrega 🛵',
  ready:     'Confirmar entrega',
};

function formatPrice(p: number) { return `R$ ${Number(p).toFixed(2).replace('.', ',')}`; }
function formatDate(d: string) {
  return new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function OrderCard({ order, onUpdateStatus, unread, onChat, acceptMinutes, delivery, onDeliveryChange }: {
  order: Order; onUpdateStatus: (id: string, s: OrderStatus) => Promise<void>; unread: number; onChat: () => void; acceptMinutes: number;
  delivery?: Delivery; onDeliveryChange: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [updating, setUpdating] = useState(false);

  // Com entregador Pá Pum em andamento, é ele quem avança o pedido (retirada e entrega com foto).
  const courierBusy = delivery?.status === 'accepted' || delivery?.status === 'picked_up';
  const next = courierBusy ? undefined : NEXT_STATUS[order.status];

  async function handleAdvance() {
    if (!next) return;
    setUpdating(true);
    try {
      await onUpdateStatus(order.id, next);
      toast.success(`Pedido #${order.order_number} → ${STATUS_LABELS[next]}`);
    } catch { toast.error('Erro ao atualizar status'); }
    finally { setUpdating(false); }
  }

  async function handleCancel() {
    if (!confirm(`Cancelar pedido #${order.order_number}?`)) return;
    setUpdating(true);
    try {
      await onUpdateStatus(order.id, 'cancelled');
      toast.success(`Pedido #${order.order_number} cancelado.`);
    } catch { toast.error('Erro ao cancelar pedido'); }
    finally { setUpdating(false); }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden card-hover animate-fade-in-up">
      {order.status === 'pending' && <AcceptCountdown since={order.pending_since ?? order.created_at} minutes={acceptMinutes} />}
      {order.status === 'cancelled' && order.cancel_reason === 'auto_timeout' && (
        <div className="px-4 py-2 text-xs font-semibold bg-gray-100 text-[#555]">
          Cancelado automaticamente: não foi aceito a tempo{order.refund_status === 'refunded' ? ' · valor estornado' : order.refund_status === 'failed' ? ' · estorno pendente' : ''}.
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
            <p className="text-xs text-[#aaa]">{formatDate(order.created_at)}</p>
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
            <div className="border-t border-gray-100 mt-2 pt-2 flex justify-between font-bold text-sm">
              <span>Total</span>
              <span className="text-[#d90b12]">{formatPrice(order.total)}</span>
            </div>
          </div>

          {/* Entrega */}
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#aaa] mb-1">Entrega</p>
            <p className="text-sm text-[#555]">{order.delivery_address}</p>
            {Number(order.delivery_fee ?? 0) > 0 && <p className="text-xs font-bold mt-1 text-[#1b7a3a]">Cliente pagou {formatPrice(Number(order.delivery_fee))} de entrega (Entregador Pá Pum)</p>}
            {order.free_shipping != null && !Number(order.courier_fee_total ?? 0) && (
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
            <p className="text-xs text-[#aaa]">{order.client_email}</p>
          </div>

          <OrderCourierBox orderId={order.id} status={order.status} delivery={delivery} onChanged={onDeliveryChange} />

          {/* Chat com o cliente */}
          <button onClick={onChat}
            className="w-full flex items-center justify-center gap-2 border-2 border-[#f5dc9a] bg-[#fff9e6] text-[#7a4d00] text-sm font-semibold py-2.5 rounded-xl hover:bg-[#fff3cc] transition-colors">
            <MessageCircle size={16} />
            {chatOpen(order.status, order.created_at) ? 'Conversar com o cliente' : 'Ver conversa'}
            {unread > 0 && <span className="ml-1 min-w-[20px] h-5 px-1.5 rounded-full bg-[#d90b12] text-white text-[11px] font-black flex items-center justify-center">{unread}</span>}
          </button>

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
                  {NEXT_LABEL[order.status]}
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
  const { unread, refresh: refreshUnread } = useUnreadChats('restaurant', restaurantId);
  const acceptMinutes = useAutoCancelMinutes();
  const [searchParams, setSearchParams] = useSearchParams();
  const [chatOrderId, setChatOrderId] = useState<string | null>(searchParams.get('chat'));
  const chatOrder = orders.find(o => o.id === chatOrderId) ?? null;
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

  return (
    <div className="bg-white rounded-2xl shadow-sm p-6 mt-5 animate-fade-in-up">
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
            {historyOrders.length > 0 && (
              <span className="text-[#aaa] text-[10px]">({historyOrders.length})</span>
            )}
          </button>
        </div>
      </div>

      <CourierStoreCard restaurantId={restaurantId} />

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2].map(i => <div key={i} className="skeleton h-16" />)}
        </div>
      ) : tab === 'active' ? (
        activeOrders.length === 0 ? (
          <div className="text-center py-10 text-[#bbb]">
            <Clock size={36} className="mx-auto mb-2 opacity-40" />
            <p className="text-sm">Nenhum pedido ativo no momento</p>
          </div>
        ) : (
          <div className="space-y-3">
            {activeOrders.map(order => (
              <OrderCard key={order.id} order={order} onUpdateStatus={updateStatus} unread={unread[order.id] ?? 0} onChat={() => setChatOrderId(order.id)} acceptMinutes={acceptMinutes} delivery={deliveries[order.id]} onDeliveryChange={reloadDeliveries} />
            ))}
          </div>
        )
      ) : (
        historyOrders.length === 0 ? (
          <div className="text-center py-10 text-[#bbb]">
            <History size={36} className="mx-auto mb-2 opacity-40" />
            <p className="text-sm">Nenhum pedido no histórico ainda</p>
          </div>
        ) : (
          <div className="space-y-3">
            {historyOrders.map(order => (
              <OrderCard key={order.id} order={order} onUpdateStatus={updateStatus} unread={unread[order.id] ?? 0} onChat={() => setChatOrderId(order.id)} acceptMinutes={acceptMinutes} delivery={deliveries[order.id]} onDeliveryChange={reloadDeliveries} />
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
  );
}
