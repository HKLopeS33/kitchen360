import { useState } from 'react';
import { Ticket, Send, Gift, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import type { MenuItem } from '../lib/supabase';
import { useCoupons, useCouponSettings, COUPON_STATUS, pct, splitLabel, type CouponRow } from '../helpers/useCoupons';

const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;

/** Cupom de lançamento: a loja escolhe um item; o admin aprova; 5 unidades com 10% pagos pelo Pá Pum. */
export function CouponRequestCard({ restaurantId, menuItems }: { restaurantId: string; menuItems: MenuItem[] }) {
  const { coupons, loading, missing, request, respond, end } = useCoupons(restaurantId);
  const [ending, setEnding] = useState<string | null>(null);
  const endCoupon = async (c: CouponRow) => {
    const msg = c.status === 'pending' ? `Cancelar o pedido de cupom de "${c.item_name}"?` : `Encerrar o cupom de "${c.item_name}"? O desconto sai do ${'cardápio'} agora (${c.used} de ${c.uses_total} usados).`;
    if (!confirm(msg)) return;
    setEnding(c.id);
    try { await end(c.id); toast.success(c.status === 'pending' ? 'Pedido cancelado.' : 'Cupom encerrado. O desconto saiu do cardápio.'); }
    catch (err: any) { toast.error(err.message); }
    finally { setEnding(null); }
  };
  const { settings } = useCouponSettings();
  // Intervalo entre pedidos: próximo pedido liberado em…
  const last = coupons.filter(c => c.origin !== 'admin' && c.status !== 'rejected').map(c => new Date(c.requested_at).getTime()).sort((a, b) => b - a)[0];
  const nextAt = last ? new Date(last + settings.cooldownDays * 86400000) : null;
  const waiting = !!nextAt && nextAt.getTime() > Date.now();
  const [itemId, setItemId] = useState('');
  const [sending, setSending] = useState(false);

  const offers = coupons.filter(c => c.status === 'offered');
  // Todos os cupons em uso ou aguardando (a loja pode ter o seu e uma oferta do Pá Pum ao mesmo tempo).
  const actives = coupons.filter(c => c.status === 'pending' || (c.status === 'approved' && c.used < c.uses_total));
  const active = actives[0];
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
    <>
    {offers.map(o => <OfferCard key={o.id} c={o} respond={respond} />)}
    <div className="rounded-2xl p-4 bg-gradient-to-br from-[#1a1a1a] to-[#3a0a0a] text-white space-y-3">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-full bg-[#ffd000] text-[#1a1a1a] flex items-center justify-center shrink-0"><Ticket size={18} /></span>
        <div>
          <p className="font-black">Cupom de lançamento</p>
          <p className="text-xs text-white/75 mt-0.5 leading-relaxed">
            <b className="text-[#ffd000]">{settings.uses} cupons de {pct(settings.percent)}</b> em um item do seu cardápio. O desconto é <b>dividido meio a meio</b> entre o Pá Pum e a loja: a parte do Pá Pum volta como <b>crédito na sua mensalidade</b> quando o pedido é entregue (até R$ 5 por cupom e R$ 15 por mês). Para lojas com a mensalidade em dia, 1 vez a cada {settings.cooldownDays} dias.
          </p>
        </div>
      </div>

      {missing ? (
        <p className="text-xs text-white/80">Em breve.</p>
      ) : loading ? (
        <div className="h-10 rounded-xl bg-white/10 animate-pulse" />
      ) : active ? (
        <div className="space-y-2">
          {actives.map(active => (
        <div key={active.id} className="rounded-xl bg-white/10 p-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <b className="truncate">{active.item_name}</b>
            <span className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full ${COUPON_STATUS[active.status].cls}`}>{COUPON_STATUS[active.status].label}</span>
          </div>
          {active.status === 'approved' && (
            <>
              <div className="mt-2 h-2 rounded-full bg-white/15 overflow-hidden">
                <div className="h-full bg-[#ffd000] rounded-full" style={{ width: `${(active.used / active.uses_total) * 100}%` }} />
              </div>
              <p className="text-xs text-white/75 mt-1.5">{active.used} de {active.uses_total} cupons usados · {pct(active.percent)} · {splitLabel(active)}{active.item_price != null && ` · de ${brl(active.item_price)} por ${brl(active.item_price * (1 - active.percent / 100))}`}</p>
            </>
          )}
          {active.status === 'pending' && <p className="text-xs text-white/75 mt-1">Você recebe um aviso quando for aprovado.</p>}
          <button type="button" onClick={() => endCoupon(active)} disabled={ending === active.id}
            className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-bold text-white/80 border border-white/25 hover:border-white/60 hover:text-white rounded-full px-2.5 py-1 disabled:opacity-50">
            <X size={12} /> {ending === active.id ? 'Encerrando…' : active.status === 'pending' ? 'Cancelar pedido' : 'Encerrar cupom'}
          </button>
        </div>
          ))}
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

      {coupons.filter(c => !actives.includes(c) && c.status !== 'offered').slice(0, 3).map(c => (
        <p key={c.id} className="text-[11px] text-white/60">
          {new Date(c.requested_at).toLocaleDateString('pt-BR')} · {c.item_name} · {COUPON_STATUS[c.status].label}{c.status === 'finished' ? ` (${c.used}/${c.uses_total})` : ''}{c.admin_note ? ` · ${c.admin_note}` : ''}
        </p>
      ))}
    </div>
    </>
  );
}

/** Oferta de cupom do Pá Pum: a loja aceita ou recusa. */
function OfferCard({ c, respond }: { c: CouponRow; respond: (id: string, accept: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const act = async (accept: boolean) => {
    if (!accept && !confirm('Recusar esta oferta de cupom?')) return;
    setBusy(true);
    try { await respond(c.id, accept); toast.success(accept ? 'Cupom aceito! O desconto já aparece no cardápio.' : 'Oferta recusada.'); }
    catch (err: any) { toast.error(err.message); setBusy(false); }
  };
  const price = c.item_price ?? 0;
  const plat = c.platform_percent ?? c.percent;
  const store = Math.max(0, c.percent - plat);
  return (
    <div className="rounded-2xl p-4 bg-white border-2 border-[#ffd000] shadow-sm space-y-3">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-full bg-[#fff3cc] text-[#d90b12] flex items-center justify-center shrink-0"><Gift size={18} /></span>
        <div className="min-w-0">
          <p className="font-black text-[#1a1a1a]">O Pá Pum ofereceu um cupom para sua loja</p>
          <p className="text-sm text-[#444] mt-0.5"><b>{c.uses_total} cupons de {pct(c.percent)}</b> em <b>{c.item_name}</b>{price > 0 && <>: de {brl(price)} por <b className="text-[#d90b12]">{brl(price * (1 - c.percent / 100))}</b></>}.</p>
          <p className="text-xs text-[#666] mt-1 leading-relaxed">
            {store <= 0
              ? <>O Pá Pum paga <b>todo o desconto</b>: o valor volta como crédito na sua mensalidade quando o pedido é entregue.</>
              : plat <= 0
                ? <>O desconto é <b>por conta da loja</b>.</>
                : <>O Pá Pum paga <b>{pct(plat)}</b> (volta como crédito na mensalidade) e a loja <b>{pct(store)}</b>{price > 0 && <> ({brl(price * store / 100)} por unidade)</>}.</>}
          </p>
        </div>
      </div>
      <div className="flex gap-2">
        <button onClick={() => act(true)} disabled={busy} className="flex-1 h-11 rounded-xl bg-[#1b7a3a] text-white text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"><Check size={16} /> Aceitar</button>
        <button onClick={() => act(false)} disabled={busy} className="h-11 px-4 rounded-xl bg-gray-100 text-[#555] text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"><X size={16} /> Recusar</button>
      </div>
    </div>
  );
}
