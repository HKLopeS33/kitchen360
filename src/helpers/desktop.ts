import { supabase } from '../lib/supabase';
import type { Order } from './useOrders';
import { receiptHtml } from './receipt';

/* Ponte com o programa PaPum para Windows (pasta desktop/). No navegador não existe. */

export interface DesktopSettings {
  printer: string; auto: boolean; copies: number; sideMargin: number; autostart: boolean;
  autoSince: string | null;   // só imprime sozinho o que chegou depois disso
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

/** Botão "Imprimir": direto na impressora escolhida (programa) ou pela janela do navegador. */
export async function printOrder(order: Order, storeName?: string): Promise<PrintResult> {
  const app = desktop();
  if (app) {
    const [s, x] = await Promise.all([app.settings(), orderExtras(order.id)]);
    if (!s.printer) return { ok: false, error: 'Escolha a impressora em Configurações > Impressora.' };
    return app.print({ html: receiptHtml(order, { storeName, ...x, sideMargin: s.sideMargin }) });
  }
  // A janela abre já no toque, senão o navegador bloqueia.
  const w = window.open('', '_blank', 'width=380,height=640');
  if (!w) return { ok: false, error: 'O navegador bloqueou a janela de impressão. Libere os pop-ups do PaPum.' };
  const x = await orderExtras(order.id);
  w.document.write(receiptHtml(order, { storeName, ...x }));
  w.document.close();
  w.onafterprint = () => w.close();
  setTimeout(() => { w.focus(); w.print(); }, 250);
  return { ok: true };
}
