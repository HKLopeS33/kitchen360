import type { Order } from './useOrders';

/* Dinheiro (app), pedido de balcão (lançado pela loja no local) e pedido feito na conversa do WhatsApp. */

export const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;

/** Pedido lançado pela loja. Sem a coluna source (relatórios), vale: sem conta e sem e-mail. */
export const isCounter = (o: Pick<Order, 'source' | 'client_id' | 'client_email'>) =>
  o.source ? o.source === 'counter' : !o.client_id && !o.client_email;

/** Pedido de balcão "para viagem" com endereço: a loja entrega. null = não tem entrega. */
const TRIP = 'Para viagem · ';
export const counterAddress = (o: Pick<Order, 'source' | 'client_id' | 'client_email' | 'delivery_address'>) =>
  isCounter(o) && o.delivery_address?.startsWith(TRIP) ? o.delivery_address.slice(TRIP.length) : null;
/** Pedido de balcão retirado ou consumido no local: sem etapa de entrega. */
export const isPickup = (o: Pick<Order, 'source' | 'client_id' | 'client_email' | 'delivery_address'>) => isCounter(o) && !counterAddress(o);

/** Pedido fechado pelo robô na conversa do WhatsApp: o cliente não tem conta no PaPum. */
export const isWhats = (o: Pick<Order, 'source'>) => o.source === 'whatsapp';

export const isCash = (o: Pick<Order, 'payment_method'>) => o.payment_method === 'cash';

/** Cartão na maquininha da loja, na entrega ('credit_card' é o cartão pago pelo app). */
export const isCardOnDelivery = (o: Pick<Order, 'payment_method' | 'source' | 'client_id' | 'client_email'>) => o.payment_method === 'card' && !isCounter(o);
/** Pedido do cliente que se paga na entrega, em dinheiro ou no cartão: nada passou pelo Mercado Pago. */
export const paysOnDelivery = (o: Pick<Order, 'payment_method' | 'source' | 'client_id' | 'client_email'>) => isCash(o) || isCardOnDelivery(o);

/** Troco a devolver (0 = não precisa). */
export function changeDue(o: Pick<Order, 'change_for' | 'total'>) {
  return Math.max(0, Math.round((Number(o.change_for ?? 0) - Number(o.total)) * 100) / 100);
}

/** "100", "100,50" ou "1.000,50" → número (NaN se não der para entender). */
export function parseMoney(t: string) {
  const s = t.trim().replace(/[R$\s]/g, '');
  if (!s) return NaN;
  const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

/** Notas comuns acima do total, para escolher com um toque. */
export function noteOptions(total: number) {
  return [10, 20, 50, 100, 200].filter(n => n > total).slice(0, 3);
}

export const METHOD_LABEL: Record<string, string> = {
  pix: 'Pix', card: 'Cartão', credit_card: 'Cartão', debit_card: 'Débito', cash: 'Dinheiro', later: 'Paga na saída',
};
export const methodLabel = (o: Pick<Order, 'payment_method'>) => METHOD_LABEL[o.payment_method ?? ''] ?? 'Outros';

/** Desconto dado no pedido inteiro (cupom com código ou primeiro pedido). */
export function orderDiscount(o: Pick<Order, 'items' | 'total' | 'delivery_fee'>) {
  const d = o.items.reduce((t, i) => t + i.price * i.quantity, 0) + Number(o.delivery_fee ?? 0) - Number(o.total);
  return d > 0.009 ? d : 0;
}
