import { useState } from 'react';
import { Ticket, Send } from 'lucide-react';
import { toast } from 'sonner';
import type { MenuItem } from '../lib/supabase';
import { useCoupons, useCouponSettings, COUPON_STATUS, pct } from '../helpers/useCoupons';

const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;

/** Cupom de lançamento: a loja escolhe um item; o admin aprova; 5 unidades com 10% pagos pelo Pá Pum. */
export function CouponRequestCard({ restaurantId, menuItems }: { restaurantId: string; menuItems: MenuItem[] }) {
  const { coupons, loading, missing, request } = useCoupons(restaurantId);
  const { settings } = useCouponSettings();
  // Intervalo entre pedidos: próximo pedido liberado em…
  const last = coupons.filter(c => c.status !== 'rejected').map(c => new Date(c.requested_at).getTime()).sort((a, b) => b - a)[0];
  const nextAt = last ? new Date(last + settings.cooldownDays * 86400000) : null;
  const waiting = !!nextAt && nextAt.getTime() > Date.now();
  const [itemId, setItemId] = useState('');
  const [sending, setSending] = useState(false);

  const active = coupons.find(c => c.status === 'pending' || (c.status === 'approved' && c.used < c.uses_total));
  const items = menuItems.filter(i => i.available);
  const picked = items.find(i => i.id === itemId);

  const send = async () => {
    if (!itemId) { toast.error('Escolha o item do cupom.'); return; }
    setSending(true);
    try { await request(itemId); toast.success('Pedido enviado! A equipe Pá Pum vai analisar.'); setItemId(''); }
    catch (err: any) { toast.error(err.message); }
    finally { setSending(false); }
  };

  return (
    <div className="rounded-2xl p-4 bg-gradient-to-br from-[#1a1a1a] to-[#3a0a0a] text-white space-y-3">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-full bg-[#ffd000] text-[#1a1a1a] flex items-center justify-center shrink-0"><Ticket size={18} /></span>
        <div>
          <p className="font-black">Cupom de lançamento</p>
          <p className="text-xs text-white/75 mt-0.5 leading-relaxed">
            <b className="text-[#ffd000]">{settings.uses} cupons de {pct(settings.percent)}</b> em um item do seu cardápio. O desconto é pago pelo Pá Pum: o valor volta como <b>crédito na sua mensalidade</b> quando o pedido é entregue. Pode pedir 1 vez a cada {settings.cooldownDays} dias.
          </p>
        </div>
      </div>

      {missing ? (
        <p className="text-xs text-white/80">Em breve.</p>
      ) : loading ? (
        <div className="h-10 rounded-xl bg-white/10 animate-pulse" />
      ) : active ? (
        <div className="rounded-xl bg-white/10 p-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <b className="truncate">{active.item_name}</b>
            <span className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full ${COUPON_STATUS[active.status].cls}`}>{COUPON_STATUS[active.status].label}</span>
          </div>
          {active.status === 'approved' && (
            <>
              <div className="mt-2 h-2 rounded-full bg-white/15 overflow-hidden">
                <div className="h-full bg-[#ffd000] rounded-full" style={{ width: `${(active.used / active.uses_total) * 100}%` }} />
              </div>
              <p className="text-xs text-white/75 mt-1.5">{active.used} de {active.uses_total} cupons usados · {pct(active.percent)}{active.item_price != null && ` · de ${brl(active.item_price)} por ${brl(active.item_price * (1 - active.percent / 100))}`}</p>
            </>
          )}
          {active.status === 'pending' && <p className="text-xs text-white/75 mt-1">Você recebe um aviso quando for aprovado.</p>}
        </div>
      ) : waiting ? (
        <div className="rounded-xl bg-white/10 p-3 text-sm">
          Você poderá pedir um novo cupom a partir de <b className="text-[#ffd000]">{nextAt!.toLocaleDateString('pt-BR')}</b>.
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <label htmlFor="coupon-item" className="text-xs font-semibold text-white/80">Item com desconto</label>
          <select id="coupon-item" value={itemId} onChange={e => setItemId(e.target.value)}
            className="h-11 rounded-xl px-3 text-sm text-[#1a1a1a] bg-white outline-none">
            <option value="">Escolha um item…</option>
            {items.map(i => <option key={i.id} value={i.id}>{i.name} — {brl(Number(i.price))}</option>)}
          </select>
          {picked && <p className="text-xs text-white/75">Sai por <b className="text-[#ffd000]">{brl(Number(picked.price) * (1 - settings.percent / 100))}</b> nas {settings.uses} primeiras vendas.</p>}
          <button onClick={send} disabled={sending || !itemId}
            className="h-11 rounded-xl bg-[#ffd000] text-[#1a1a1a] text-sm font-black flex items-center justify-center gap-2 disabled:opacity-50">
            <Send size={15} /> {sending ? 'Enviando…' : 'Pedir cupom'}
          </button>
        </div>
      )}

      {coupons.filter(c => c !== active).slice(0, 3).map(c => (
        <p key={c.id} className="text-[11px] text-white/60">
          {new Date(c.requested_at).toLocaleDateString('pt-BR')} · {c.item_name} · {COUPON_STATUS[c.status].label}{c.status === 'finished' ? ` (${c.used}/${c.uses_total})` : ''}{c.admin_note ? ` · ${c.admin_note}` : ''}
        </p>
      ))}
    </div>
  );
}
