import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Clock } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Order, OrderStatus } from '../helpers/useOrders';
import type { Delivery } from '../helpers/couriers';
import { useOwnCouriers } from './OwnCouriers';
import { askCancelReason } from './CancelReasonDialog';
import { isCash, isCounter, isPickup, paysOnDelivery } from '../helpers/orderKind';

/** Esgota (ou volta a vender) um item do cardápio direto do pedido. */
export function SoldOutButton({ itemId, name }: { itemId?: string; name: string }) {
  const [off, setOff] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!itemId) return null;
  async function toggle() {
    setBusy(true);
    const { data, error } = await supabase.from('menu_items').update({ available: off }).eq('id', itemId).select('available').maybeSingle();
    setBusy(false);
    if (error) { toast.error('Não foi possível alterar o item.'); return; }
    if (off && data && !data.available) { toast.error(`A quantidade de "${name}" acabou. Informe uma nova quantidade no cardápio.`); return; }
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
export function useAutoCancelMinutes() {
  const [min, setMin] = useState(10);
  useEffect(() => {
    void supabase.from('app_settings').select('value').eq('key', 'auto_cancel_minutes').maybeSingle()
      .then(({ data }) => { const n = Number(data?.value); if (n > 0) setMin(n); });
  }, []);
  return min;
}

/** "Aceite em 3:42" — conta regressiva até o cancelamento automático. */
export function AcceptCountdown({ since, minutes, cash }: { since: string; minutes: number; cash?: boolean }) {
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
        ? <span>Aceite em <b className="tabular-nums">{mm}:{ss}</b> — depois disso o pedido é cancelado{cash ? '' : ', estornado'} e a loja fecha.</span>
        : <span>Tempo esgotado: o pedido será cancelado{cash ? '' : ' e estornado'} em até 1 minuto, com taxa para a loja.</span>}
    </div>
  );
}

export const STATUS_LABELS: Record<OrderStatus, string> = {
  awaiting_payment: 'Aguardando pagamento',
  pending:   'Aguardando',
  preparing: 'Preparando',
  ready:     'Saiu p/ entrega',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
};

export const STATUS_COLORS: Record<OrderStatus, string> = {
  awaiting_payment: 'bg-orange-50 text-orange-600 border-orange-200',
  pending:   'bg-yellow-50 text-yellow-700 border-yellow-200',
  preparing: 'bg-blue-50 text-blue-700 border-blue-200',
  ready:     'bg-[#e6f6ea] text-[#1b7a3a] border-[#bfe5c9]',
  delivered: 'bg-gray-50 text-gray-500 border-gray-200',
  cancelled: 'bg-red-50 text-red-600 border-red-200',
};

export const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  pending:   'preparing',
  preparing: 'ready',
  ready:     'delivered',
};

export const NEXT_LABEL: Partial<Record<OrderStatus, string>> = {
  pending:   'Iniciar preparo',
  preparing: 'Saiu para entrega 🛵',
  ready:     'Confirmar entrega',
};

/** No balcão não tem entrega: do preparo vai direto para entregue ao cliente. */
export const nextLabel = (o: Order) => (isPickup(o) && o.status !== 'pending' ? 'Entregue ao cliente' : NEXT_LABEL[o.status]);

export function formatPrice(p: number) { return `R$ ${Number(p).toFixed(2).replace('.', ',')}`; }

/** Avançar/cancelar o pedido (mesma regra no card do celular e no painel do computador). */
export function useOrderActions(order: Order, delivery: Delivery | undefined, onUpdateStatus: (id: string, s: OrderStatus, reason?: string) => Promise<void>) {
  const [updating, setUpdating] = useState(false);
  const own = useOwnCouriers();
  // Com entregador PaPum em andamento, é ele quem avança o pedido (retirada e entrega com foto).
  const courierBusy = delivery?.status === 'accepted' || delivery?.status === 'picked_up';
  const next = courierBusy ? undefined : isPickup(order) && order.status === 'preparing' ? 'delivered' as const : NEXT_STATUS[order.status];
  const paidOnline = !paysOnDelivery(order) && !isCounter(order); // só aí existe valor para devolver
  async function advance() {
    if (!next) return;
    // Saindo para entrega sem entregador da loja escolhido: pergunta antes.
    if (next === 'ready' && own && !(await own.confirmDispatch(order, delivery))) return;
    setUpdating(true);
    try {
      await onUpdateStatus(order.id, next);
      toast.success(`Pedido #${order.order_number} → ${STATUS_LABELS[next]}`);
    } catch { toast.error('Erro ao atualizar status'); }
    finally { setUpdating(false); }
  }
  async function cancel() {
    let late = paidOnline ? '\n\nO valor pago será devolvido ao cliente.' : isCounter(order) ? '' : `\n\nO pedido é ${isCash(order) ? 'em dinheiro' : 'no cartão, na entrega'}: não há valor a devolver.`;
    if (order.status === 'pending') {
      // Passou do tempo de aceite: cancelar à mão também gera a taxa (quem cobra é o banco).
      const { data } = await supabase.from('app_settings').select('key, value').in('key', ['auto_cancel_minutes', 'auto_cancel_fee']);
      const conf = Object.fromEntries(((data as { key: string; value: string }[]) ?? []).map(r => [r.key, Number(r.value)]));
      const minutes = conf.auto_cancel_minutes > 0 ? conf.auto_cancel_minutes : 10;
      const fee = conf.auto_cancel_fee ?? 1;
      if (Date.now() - new Date(order.pending_since ?? order.created_at).getTime() >= minutes * 60000) {
        late = `\n\nO prazo de ${minutes} minutos para aceitar já passou.${paidOnline ? ' O cliente será reembolsado.' : ''}${fee > 0 ? ` A taxa de ${formatPrice(fee)} entra na sua próxima mensalidade.` : ''}`;
      }
    }
    const reason = await askCancelReason(`Cancelar pedido #${order.order_number}`, late.trim());
    if (reason === null) return;
    setUpdating(true);
    try {
      await onUpdateStatus(order.id, 'cancelled', reason);
      toast.success(`Pedido #${order.order_number} cancelado.`);
    } catch { toast.error('Erro ao cancelar pedido'); }
    finally { setUpdating(false); }
  }
  return { next, updating, advance, cancel, canCancel: ['pending', 'preparing'].includes(order.status) };
}
