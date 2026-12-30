import { useEffect, useState } from 'react';
import { useParams, Link, Navigate, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2, Clock, ChefHat, PackageCheck, Truck, XCircle,
  ArrowLeft, MapPin, Store, Zap, MessageCircle,
} from 'lucide-react';
import { useOrderTracking, type Order, type OrderStatus } from '../helpers/useOrders';
import { OrderReview } from '../components/OrderReview';
import { OrderChat, chatOpen } from '../components/OrderChat';
import { orderDiscount } from '../helpers/orderKind';
import { useUnreadChats } from '../helpers/useOrderChat';
import { useAuth, isGuest } from '../helpers/useAuth';
import { CourierTracking } from '../components/CourierTracking';
import { CashBox } from '../components/Cash';
import { isCash, isCardOnDelivery, paysOnDelivery } from '../helpers/orderKind';
import { cancelReasonText } from '../components/CancelReasonDialog';

const STEPS: { key: OrderStatus; label: string; desc: string; icon: React.ReactNode }[] = [
  { key: 'pending',   label: 'Pedido recebido',   desc: 'O estabelecimento recebeu seu pedido e vai confirmá-lo em instantes.', icon: <CheckCircle2 size={20} /> },
  { key: 'preparing', label: 'Em preparo',        desc: 'Seu pedido está sendo preparado com cuidado.',                          icon: <ChefHat size={20} /> },
  { key: 'ready',     label: 'Saiu para entrega', desc: 'Seu pedido está a caminho. Fique de olho na porta!',                         icon: <Truck size={20} /> },
  { key: 'delivered', label: 'Entregue',          desc: 'Pedido entregue. Bom apetite! 🎉',                                      icon: <PackageCheck size={20} /> },
];

const STEP_INDEX: Record<OrderStatus, number> = { awaiting_payment: -1, pending: 0, preparing: 1, ready: 2, delivered: 3, cancelled: -1 };

function formatPrice(p: number) { return `R$ ${Number(p).toFixed(2).replace('.', ',')}`; }
function formatDate(d: string) {
  return new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function buildWhatsAppUrl(order: Order & { restaurant_phone?: string }) {
  const phone = (order.restaurant_phone ?? '').replace(/\D/g, '');
  if (!phone) return null;
  const fullPhone = phone.startsWith('55') ? phone : `55${phone}`;
  const date = formatDate(order.created_at);
  const total = formatPrice(order.total);
  const msg = `Olá! Gostaria de informações sobre meu pedido *#${order.order_number}*.\n\n${paysOnDelivery(order) && order.payment_status !== 'approved' ? `Pagamento ${isCash(order) ? 'em dinheiro' : 'no cartão, na entrega'}` : 'Valor pago'}: *${total}*\nRealizado em: ${date}`;
  return `https://wa.me/${fullPhone}?text=${encodeURIComponent(msg)}`;
}

export function OrderTracking() {
  const { id } = useParams<{ id: string }>();
  const { order, isLoading, notFound } = useOrderTracking(id ?? null);
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [showChat, setShowChat] = useState(searchParams.get('chat') === '1');
  const { unread, refresh: refreshUnread } = useUnreadChats('client', user?.id ?? null);
  // Aviso de resposta da loja abre a conversa (/pedido/:id?chat=1).
  useEffect(() => { if (searchParams.get('chat') === '1') setShowChat(true); }, [searchParams]);
  const closeChat = () => {
    setShowChat(false);
    if (searchParams.has('chat')) setSearchParams({}, { replace: true });
    void refreshUnread();
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#f7f5f0] flex items-center justify-center">
        <div className="flex items-center gap-2 text-[#aaa] text-sm"><div className="w-4 h-4 border-2 border-[#e8590c] border-t-transparent rounded-full animate-spin" />Carregando pedido...</div>
      </div>
    );
  }

  if (notFound || !order) {
    return (
      <div className="min-h-screen bg-[#f7f5f0] flex flex-col items-center justify-center gap-4 px-4">
        <XCircle size={56} className="text-gray-300" />
        <h2 className="text-xl font-bold text-[#333]">Pedido não encontrado</h2>
        <Link to="/restaurantes" className="text-[#d90b12] font-semibold hover:underline">Voltar aos estabelecimentos</Link>
      </div>
    );
  }

  if (order.status === 'awaiting_payment') {
    return <Navigate to={`/pagamento-pendente/${order.id}`} replace />;
  }

  const cancelled = order.status === 'cancelled';
  const currentIndex = STEP_INDEX[order.status];
  const whatsappUrl = buildWhatsAppUrl(order);

  return (
    <div className="min-h-screen bg-[#f7f5f0]">
      <header className="bg-white border-b border-gray-100 sticky top-0 z-10">
        <div className="max-w-2xl lg:max-w-3xl mx-auto safe-px py-4 flex items-center gap-3">
          <Link to="/restaurantes" className="text-[#555] hover:text-[#1a1a1a]">
            <ArrowLeft size={22} />
          </Link>
          <span className="font-bold text-[#1a1a1a] flex items-center gap-2">
            <Zap size={18} className="text-[#e8590c]" /> Acompanhar pedido
          </span>
        </div>
      </header>

      <main className="max-w-2xl lg:max-w-3xl mx-auto safe-px py-6 space-y-5">

        {/* Cabeçalho do pedido */}
        <div className="bg-white rounded-2xl shadow-sm p-5 flex items-center justify-between animate-fade-in-up">
          <div>
            <p className="text-xs text-[#999] mb-0.5">Pedido</p>
            <p className="text-2xl font-black bg-gradient-to-r from-[#d90b12] to-[#e8590c] bg-clip-text text-transparent">#{order.order_number}</p>
            <p className="text-xs text-[#aaa] mt-1">{formatDate(order.created_at)}</p>
            {order.restaurant_name && (
              <Link to={`/restaurantes/${order.restaurant_id}`} className="mt-1.5 inline-flex items-center gap-1 text-sm font-semibold text-[#d90b12] hover:underline">
                <Store size={14} className="text-[#e8590c]" /> {order.restaurant_name}
              </Link>
            )}
          </div>
          <span className={`px-3 py-1.5 rounded-full text-xs font-bold ${
            cancelled ? 'bg-red-50 text-red-600' : 'bg-[#e6f6ea] text-[#1b7a3a]'
          }`}>
            {cancelled ? 'Cancelado' : STEPS[currentIndex]?.label}
          </span>
        </div>

        {!cancelled && <CourierTracking orderId={order.id} restaurantId={order.restaurant_id} />}

        {isGuest(user) && (
          <Link to="/meus-dados" className="block rounded-2xl bg-[#fff7dc] border border-[#f1dc9b] p-4 text-sm text-[#5c4300]">
            <b className="text-[#1a1a1a]">Acompanhe por este aparelho.</b> Você pediu sem cadastro. Para ver seus pedidos em outro celular, <span className="font-bold text-[#d90b12] underline">crie sua conta</span>.
          </Link>
        )}

        {/* Linha do tempo */}
        {cancelled ? (
          <div className="bg-white rounded-2xl shadow-sm p-6 flex items-start gap-4">
            <div className="w-10 h-10 rounded-full bg-red-50 text-red-500 flex items-center justify-center shrink-0">
              <XCircle size={20} />
            </div>
            <div>
              <p className="font-bold text-[#1a1a1a]">Pedido cancelado</p>
              {order.cancel_reason && <p className="text-sm text-[#1a1a1a] mt-1"><b>Motivo:</b> {cancelReasonText(order.cancel_reason)}</p>}
              <p className="text-sm text-[#888] mt-0.5">
                {paysOnDelivery(order)
                  ? `Esse pedido foi cancelado. Como era ${isCardOnDelivery(order) ? 'no cartão, na entrega' : 'em dinheiro'}, você não pagou nada.`
                  : 'Esse pedido foi cancelado pelo estabelecimento. Em caso de pagamento já realizado, o estorno será processado pelo Mercado Pago.'}
              </p>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-2xl shadow-sm p-6 animate-fade-in-up">
            <div className="relative">
              {/* Linha vertical contínua de fundo */}
              <div className="absolute left-5 top-5 bottom-5 w-0.5 bg-gray-100 -translate-x-1/2" />
              {/* Linha vertical de progresso */}
              {currentIndex > 0 && (
                <div
                  className="absolute left-5 top-5 w-0.5 bg-[#d90b12] -translate-x-1/2 transition-all"
                  style={{ height: `calc(${(currentIndex / (STEPS.length - 1)) * 100}% - ${currentIndex === STEPS.length - 1 ? '40px' : '0px'})` }}
                />
              )}
              <div className="space-y-7 relative">
                {STEPS.map((step, i) => {
                  const done = i <= currentIndex;
                  const active = i === currentIndex;
                  return (
                    <div key={step.key} className="flex items-center gap-4">
                      {/* Indicador */}
                      <div className={`relative z-10 w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-all duration-300 ${
                        done ? 'bg-gradient-to-b from-[#c4080f] to-[#d90b12] text-white shadow-[0_2px_10px_rgba(217,11,18,0.3)]' : 'bg-gray-100 text-gray-300'
                      } ${active ? 'ring-4 ring-[#fff3cc] scale-110' : ''}`}>
                        {step.icon}
                      </div>
                      {/* Texto */}
                      <div>
                        <p className={`font-bold text-sm leading-tight ${done ? 'text-[#1a1a1a]' : 'text-[#bbb]'}`}>
                          {step.label}
                          {active && <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-bold text-[#e8590c] uppercase tracking-wide align-middle"><Clock size={11} className="animate-pulse" /> Agora</span>}
                        </p>
                        <p className={`text-xs mt-0.5 leading-snug ${done ? 'text-[#888]' : 'text-[#ccc]'}`}>{step.desc}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Chat com a loja */}
        {user && (
          <button onClick={() => setShowChat(true)}
            className="relative flex items-center justify-center gap-2.5 w-full py-3.5 bg-[#d90b12] hover:bg-[#b8070d] text-white font-bold rounded-2xl shadow-sm transition-colors animate-fade-in-up">
            <MessageCircle size={18} />
            {chatOpen(order.status, order.created_at) ? 'Conversar com a loja' : 'Ver conversa com a loja'}
            {!!unread[order.id] && (
              <span className="absolute right-4 min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#ffd000] text-[#1a1a1a] text-xs font-black flex items-center justify-center">
                {unread[order.id]}
              </span>
            )}
          </button>
        )}
        {showChat && (
          <OrderChat
            orderId={order.id}
            orderNumber={order.order_number}
            myRole="client"
            title={order.restaurant_name ?? 'Estabelecimento'}
            closed={!chatOpen(order.status, order.created_at)}
            onClose={closeChat}
          />
        )}

        {/* Avaliação (depois de entregue) */}
        {order.status === 'delivered' && <OrderReview orderId={order.id} restaurantName={order.restaurant_name} />}

        {/* Detalhes do pedido */}
        <div className="bg-white rounded-2xl shadow-sm p-5 space-y-4 animate-fade-in-up">
          <h3 className="font-bold text-[#1a1a1a] flex items-center gap-2">
            <Store size={16} className="text-[#e8590c]" /> Itens do pedido
          </h3>
          <div className="space-y-2">
            {order.items.map((item, i) => (
              <div key={i} className="flex items-start justify-between gap-3 text-sm">
                <span className="text-[#555] min-w-0">
                  {item.quantity}× {item.name}
                  {!!item.options?.length && <span className="block text-xs text-[#888]">{item.options.map(o => o.name).join(', ')}</span>}
                  {item.note && <span className="block text-xs text-[#888] italic">Obs.: {item.note}</span>}
                </span>
                <span className="font-semibold text-[#333] shrink-0">{formatPrice(item.price * item.quantity)}</span>
              </div>
            ))}
          </div>
          {orderDiscount(order) > 0 && (
            <div className="flex items-center justify-between text-sm text-[#1b7a3a] font-semibold">
              <span>Desconto{order.discount_code ? ` · cupom ${order.discount_code}` : ''}</span><span>− {formatPrice(orderDiscount(order))}</span>
            </div>
          )}
          <div className="border-t border-gray-100 pt-3 flex items-center justify-between">
            <span className="text-[#666] font-medium text-sm">Total</span>
            <span className="text-xl font-black text-[#d90b12]">{formatPrice(order.total)}</span>
          </div>
          <CashBox order={order} client />
        </div>

        {/* Endereço */}
        <div className="bg-white rounded-2xl shadow-sm p-5 animate-fade-in-up">
          <h3 className="font-bold text-[#1a1a1a] flex items-center gap-2 mb-2">
            <MapPin size={16} className="text-[#e8590c]" /> Entrega
          </h3>
          <p className="text-sm text-[#666]">{order.delivery_address}</p>
          {order.free_shipping != null && !Number(order.delivery_fee ?? 0) && (
            <p className={`text-xs font-bold mt-1 ${order.free_shipping ? 'text-[#1b7a3a]' : 'text-[#888]'}`}>
              {order.free_shipping ? 'Frete grátis' : 'Frete a combinar com a loja'}
            </p>
          )}
          {order.notes && <p className="text-xs text-[#999] mt-1.5">Obs: {order.notes}</p>}
        </div>

        {/* Botão WhatsApp do estabelecimento */}
        {whatsappUrl && (
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 w-full py-3 bg-white border border-[#25D366]/40 text-[#128c4a] hover:bg-[#f0fbf4] font-semibold text-sm rounded-2xl transition-colors animate-fade-in-up"
          >
            <MessageCircle size={16} />
            Falar pelo WhatsApp
          </a>
        )}

        <Link to="/restaurantes"
          className="flex items-center justify-center gap-2 text-sm font-semibold text-[#d90b12] hover:underline py-2">
          <ArrowLeft size={15} /> Voltar aos estabelecimentos
        </Link>
      </main>
    </div>
  );
}
