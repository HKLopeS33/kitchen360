import type { Order } from './useOrders';

/* Comanda de 80 mm, igual no programa de Windows e no navegador.
   Tudo em preto puro: impressora térmica não imprime cinza. */

export interface ReceiptInfo { storeName?: string; phone?: string | null; courier?: string | null; sideMargin?: number }

const esc = (t: unknown) => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;

export function formatPhone(p?: string | null) {
  let d = (p ?? '').replace(/\D/g, '');
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
    : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : (p ?? '').trim();
}

export function orderPayment(o: Pick<Order, 'payment_method' | 'payment_status'>) {
  const m = o.payment_method === 'pix' ? 'Pix' : o.payment_method === 'card' || o.payment_method === 'credit_card' ? 'Cartão' : o.payment_method === 'debit_card' ? 'Débito' : o.payment_method ?? '';
  return [m, o.payment_status === 'approved' ? 'PAGO' : ''].filter(Boolean).join(' - ');
}

export function receiptHtml(o: Order, { storeName, phone, courier, sideMargin = 2 }: ReceiptInfo = {}) {
  const side = Math.min(8, Math.max(2, Number(sideMargin) || 2));
  const items = o.items.map(i => `
    <div class="item"><span class="q">${i.quantity}x</span><span class="n">${esc(i.name)}</span><span class="p">${brl(i.price * i.quantity)}</span></div>
    ${(i.options ?? []).map(op => `<div class="opt">+ ${esc(op.name)}</div>`).join('')}
    ${i.note ? `<div class="opt b">OBS: ${esc(i.note)}</div>` : ''}`).join('<div class="gap"></div>');
  const subtotal = o.items.reduce((t, i) => t + i.price * i.quantity, 0);
  const fee = Number(o.delivery_fee ?? 0);
  const discount = subtotal + fee - Number(o.total);
  const row = (l: string, v: string, c = '') => `<div class="row ${c}"><span>${l}</span><span>${v}</span></div>`;
  const pay = orderPayment(o);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Pedido #${esc(o.order_number)}</title><style>
@page{margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:80mm;background:#fff}
body{padding:2mm ${side}mm;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.35;color:#000;overflow-wrap:anywhere}
.c{text-align:center}.b{font-weight:700}
.store{font-size:16px;font-weight:700}
.num{font-size:26px;font-weight:900;line-height:1.2;margin:1.5mm 0 .5mm}
hr{border:0;border-top:1px dashed #000;margin:3mm 0}
h2{font-size:12px;font-weight:700;letter-spacing:.5px;margin-bottom:1.5mm}
.f{margin-bottom:1.8mm}.f:last-child{margin-bottom:0}.f small{display:block;font-size:11px}.f strong{display:block;font-size:15px;line-height:1.3}
.item{display:flex;gap:2mm;font-size:14px;font-weight:700}.q{flex:none}.n{flex:1;min-width:0}.p{flex:none;white-space:nowrap}
.opt{padding-left:7mm;font-size:13px}.gap{height:2mm}
.row{display:flex;justify-content:space-between;gap:2mm;margin-bottom:1mm}
.total{font-size:20px;font-weight:900;margin:1.5mm 0}
.box{border:1px solid #000;padding:2mm;margin-top:2mm;font-weight:700}
.line{border-bottom:1px solid #000;height:8mm}
.item,.row,.f,.box{break-inside:avoid}
</style></head><body>
<div class="c"><div class="store">${esc(storeName || 'PaPum')}</div><div class="num">PEDIDO #${esc(o.order_number)}</div><div>${new Date(o.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Recife' })}</div></div>
<hr>
<div class="f"><small>Cliente</small><strong>${esc(o.client_name || 'Cliente')}</strong></div>
<div class="f"><small>Telefone</small><strong>${esc(formatPhone(phone)) || 'Não informado'}</strong></div>
<div class="f"><small>Endereço</small><strong>${esc(o.delivery_address || 'Não informado')}</strong></div>
${o.notes ? `<div class="box">OBS: ${esc(o.notes)}</div>` : ''}
<hr>
<h2>ITENS</h2>${items}
<hr>
${fee > 0 || discount > 0.009 ? row('Subtotal', brl(subtotal)) : ''}${fee > 0 ? row('Entrega', brl(fee)) : ''}${discount > 0.009 ? row('Desconto', `- ${brl(discount)}`) : ''}
${row('TOTAL', brl(o.total), 'total')}
${pay ? row('Pagamento', esc(pay), 'b') : ''}
<hr>
<div class="f"><small>Entregador</small>${courier ? `<strong>${esc(courier)}</strong>` : '<div class="line"></div>'}</div>
<hr><div class="c">papumdelivery.com.br</div>
</body></html>`;
}
