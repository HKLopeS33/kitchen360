import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Zap, Package, ChevronRight, Store, Star } from 'lucide-react';
import { useAuth } from '../helpers/useAuth';
import { useClientOrders, type OrderStatus } from '../helpers/useOrders';
import { supabase } from '../lib/supabase';

const STATUS_LABELS: Record<OrderStatus, string> = {
  awaiting_payment: 'Aguardando pagamento',
  pending: 'Aguardando',
  preparing: 'Preparando',
  ready: 'Pronto / a caminho',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
};

const STATUS_COLORS: Record<OrderStatus, string> = {
  awaiting_payment: 'bg-orange-50 text-orange-600',
  pending: 'bg-yellow-50 text-yellow-700',
  preparing: 'bg-blue-50 text-blue-700',
  ready: 'bg-[#e6f6ea] text-[#1b7a3a]',
  delivered: 'bg-gray-100 text-gray-500',
  cancelled: 'bg-red-50 text-red-600',
};

function formatPrice(p: number) { return `R$ ${Number(p).toFixed(2).replace('.', ',')}`; }
function formatDate(d: string) {
  return new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function ClientOrders() {
  const { user } = useAuth();
  const { orders, isLoading } = useClientOrders(user?.id ?? null);
  // Pedidos já avaliados (para mostrar "Avaliar pedido" só nos que faltam).
  const [reviewed, setReviewed] = useState<Set<string>>(new Set());
  const [reviewsReady, setReviewsReady] = useState(false);
  useEffect(() => {
    if (!user) return;
    void supabase.from('reviews').select('order_id').eq('client_id', user.id).then(({ data, error }) => {
      if (error) return; // avaliações ainda não ativadas no banco
      setReviewed(new Set((data ?? []).map(r => r.order_id as string)));
      setReviewsReady(true);
    });
  }, [user]);

  return (
    <div className="min-h-screen bg-[#f7f5f0]">
      <header className="bg-white border-b border-gray-100 sticky top-0 z-10">
        <div className="max-w-2xl lg:max-w-3xl mx-auto safe-px py-4 flex items-center gap-3">
          <Link to="/restaurantes" className="text-[#555] hover:text-[#1a1a1a]">
            <ArrowLeft size={22} />
          </Link>
          <span className="font-bold text-[#1a1a1a] flex items-center gap-2">
            <Zap size={18} className="text-[#e8590c]" /> Meus pedidos
          </span>
        </div>
      </header>

      <main className="max-w-2xl lg:max-w-3xl mx-auto safe-px py-6">
        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map(i => (
              <div key={i} className="bg-white rounded-2xl p-5 shadow-sm h-24 flex items-center gap-4">
                <div className="skeleton h-12 w-12 rounded-xl shrink-0" />
                <div className="flex-1 space-y-2"><div className="skeleton h-3 w-1/2 rounded" /><div className="skeleton h-3 w-3/4 rounded" /></div>
              </div>
            ))}
          </div>
        ) : orders.length === 0 ? (
          <div className="text-center py-20 animate-fade-in">
            <div className="w-20 h-20 rounded-full bg-[#fff3cc] flex items-center justify-center mx-auto mb-4">
              <Package size={32} className="text-[#e8590c]" />
            </div>
            <p className="text-[#888] text-lg font-semibold">Você ainda não fez pedidos</p>
            <Link to="/restaurantes" className="inline-block mt-4 text-sm font-semibold text-[#d90b12] hover:underline">
              Ver estabelecimentos
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map((order, idx) => (
              <Link
                key={order.id}
                to={order.status === 'awaiting_payment' ? `/pagamento-pendente/${order.id}` : `/pedido/${order.id}${order.status === 'delivered' && reviewsReady && !reviewed.has(order.id) ? '#avaliar' : ''}`}
                style={{ animationDelay: `${idx * 50}ms` }}
                className="block bg-white rounded-2xl shadow-sm card-hover animate-fade-in-up p-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 rounded-xl overflow-hidden bg-[#fff3cc] flex items-center justify-center shrink-0">
                      {order.restaurant_image
                        ? <img src={order.restaurant_image} alt="" className="w-full h-full object-cover" loading="lazy" />
                        : <Store size={20} className="text-[#e8590c]" />}
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-[#1a1a1a] truncate">{order.restaurant_name ?? 'Estabelecimento'}</p>
                      <p className="text-xs text-[#999] mt-0.5">Pedido #{order.order_number} · {formatDate(order.created_at)}</p>
                      <p className="text-xs text-[#888] mt-1 line-clamp-1">
                        {order.items.map(i => `${i.quantity}× ${i.name}`).join(', ')}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${STATUS_COLORS[order.status]}`}>
                      {STATUS_LABELS[order.status]}
                    </span>
                    <span className="font-black text-[#d90b12] text-sm">{formatPrice(order.total)}</span>
                  </div>
                </div>
                <div className="flex items-center justify-between mt-1">
                  {order.status === 'delivered' && reviewsReady && !reviewed.has(order.id) ? (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-[#d90b12] bg-[#fff3cc] px-2.5 py-1 rounded-full">
                      <Star size={12} className="fill-[#ffb800] text-[#ffb800]" /> Avaliar pedido
                    </span>
                  ) : <span />}
                  <ChevronRight size={16} className="text-[#bbb]" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
