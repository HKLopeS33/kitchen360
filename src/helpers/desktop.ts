import { supabase } from '../lib/supabase';
import type { Order } from './useOrders';
import { receiptHtml } from './receipt';
import { isCounter } from './orderKind';

/* Ponte com o programa PaPum para Windows (pasta desktop/). No navegador não existe. */

export interface DesktopSettings {
  printer: string; auto: boolean; copies: number; sideMargin: number; autostart: boolean;
  autoSince: string | null;   // só imprime sozinho o que chegou depois disso
  paper?: 'fit' | 'driver' | 'raw';   // programa antigo não tem

}
export interface PrintResult { ok: boolean; skipped?: boolean; error?: string }
export interface DesktopBridge {
  version: string;
  settings: () => Promise<DesktopSettings>;
  save: (p: Partial<DesktopSettings>) => Promise<DesktopSettings>;
  printers: () => Promise<{ name: string; label: string }[]>;
  /** autoId: pedido da impressão automática; o programa nunca repete o mesmo. */
  print: (job: { html: string; autoId?: string }) => Promise<PrintResult>;
  printed: (ids: string[]) => Promise<string[]>;
}
declare global { interface Window { papumDesktop?: DesktopBridge } }

export const desktop = (): DesktopBridge | undefined => (typeof window === 'undefined' ? undefined : window.papumDesktop);
/** Avisa as telas abertas que a configuração mudou. */
export const DESKTOP_EVENT = 'papum-desktop-settings';

/** Telefone do cliente e entregador da loja já escolhido. */
export async function orderExtras(orderId: string): Promise<{ phone: string | null; courier: string | null }> {
  const [p, d] = await Promise.all([
    supabase.rpc('store_order_phone', { p_order: orderId }),
    supabase.from('store_deliveries').select('store_couriers(name)').eq('order_id', orderId).maybeSingle(),
  ]);
  const c = (d.data as { store_couriers?: { name: string } | null } | null)?.store_couriers;
  return { phone: (p.data as string | null) ?? null, courier: c?.name ?? null };
}

/** Janela de impressão do navegador. Abrir já no toque, antes de esperar o banco, senão ele bloqueia. */
export const openPrintWindow = () => (desktop() ? null : window.open('', '_blank', 'width=380,height=640'));

/** Botão "Imprimir": direto na impressora escolhida (programa) ou pela janela do navegador.
 *  autoId: não repete se a impressão automática já imprimiu este pedido. */
export async function printOrder(order: Order, storeName?: string, opts: { win?: Window | null; autoId?: string } = {}): Promise<PrintResult> {
  const app = desktop();
  const extras = () => (isCounter(order) ? Promise.resolve({ phone: null, courier: null }) : orderExtras(order.id));
  if (app) {
    const [s, x] = await Promise.all([app.settings(), extras()]);
    if (!s.printer) return { ok: false, error: 'Escolha a impressora em Configurações > Impressora.' };
    return app.print({ html: receiptHtml(order, { storeName, ...x, sideMargin: s.sideMargin }), autoId: opts.autoId });
  }
  const w = 'win' in opts ? opts.win : openPrintWindow();
  if (!w) return { ok: false, error: 'O navegador bloqueou a janela de impressão. Libere os pop-ups do PaPum.' };
  const x = await extras();
  w.document.write(receiptHtml(order, { storeName, ...x }));
  w.document.close();
  w.onafterprint = () => w.close();
  setTimeout(() => { w.focus(); w.print(); }, 250);
  return { ok: true };
}
