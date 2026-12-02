import { useState } from 'react';
import { Check, X, Ticket } from 'lucide-react';
import { toast } from 'sonner';
import { useCoupons, COUPON_STATUS, type CouponRow } from '../../helpers/useCoupons';

const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;

/** Pedidos de cupom das lojas: aprovar/recusar e acompanhar o uso. */
export function AdminCoupons() {
  const { coupons, loading, missing, decide } = useCoupons(null, true);

  if (missing) {
    return <div className="bg-white rounded-2xl shadow-sm p-5 text-sm text-[#555]">Para ativar os cupons, rode o arquivo <b>supabase-coupons.sql</b> no SQL Editor do Supabase.</div>;
  }

  const pending = coupons.filter(c => c.status === 'pending');
  const others = coupons.filter(c => c.status !== 'pending');
  // Custo estimado do Pá Pum com os cupons ativos/encerrados (10% × unidades usadas).
  const cost = others.filter(c => c.status !== 'rejected')
    .reduce((t, c) => t + (c.item_price ?? 0) * (c.percent / 100) * c.used, 0);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl shadow-sm p-4 flex items-start gap-3">
        <span className="w-10 h-10 rounded-full bg-[#fff3cc] text-[#d90b12] flex items-center justify-center shrink-0"><Ticket size={18} /></span>
        <div className="text-sm text-[#555]">
          <p className="font-bold text-[#1a1a1a]">Cupom de lançamento</p>
          Cada loja pode pedir <b>5 cupons de 10%</b> em um item. Ao aprovar, o desconto entra no cardápio; quando o pedido é entregue, o valor vira crédito na mensalidade da loja.
          <p className="mt-1 text-xs text-[#888]">Descontos já usados (custo do Pá Pum): <b>{brl(cost)}</b></p>
        </div>
      </div>

      <section>
        <h3 className="text-sm font-bold text-[#1a1a1a] mb-2">Aguardando aprovação {pending.length > 0 && <span className="ml-1 text-[#d90b12]">({pending.length})</span>}</h3>
        {loading ? <div className="h-24 rounded-2xl bg-white animate-pulse" /> : pending.length === 0 ? (
          <p className="bg-white rounded-2xl shadow-sm p-5 text-sm text-[#888] text-center">Nenhum pedido pendente.</p>
        ) : (
          <div className="space-y-2.5">{pending.map(c => <PendingCard key={c.id} c={c} decide={decide} />)}</div>
        )}
      </section>

      {others.length > 0 && (
        <section>
          <h3 className="text-sm font-bold text-[#1a1a1a] mb-2">Histórico</h3>
          <div className="bg-white rounded-2xl shadow-sm divide-y divide-gray-50">
            {others.map(c => (
              <div key={c.id} className="px-4 py-3 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-[#1a1a1a] truncate">{c.restaurant_name} · {c.item_name}</p>
                  <p className="text-[11px] text-[#888]">{c.used}/{c.uses_total} usados · {new Date(c.requested_at).toLocaleDateString('pt-BR')}{c.admin_note ? ` · ${c.admin_note}` : ''}</p>
                </div>
                <span className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full ${COUPON_STATUS[c.status].cls}`}>{COUPON_STATUS[c.status].label}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function PendingCard({ c, decide }: { c: CouponRow; decide: (id: string, s: 'approved' | 'rejected', note?: string) => Promise<void> }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (s: 'approved' | 'rejected') => {
    if (s === 'rejected' && !note.trim() && !confirm('Recusar sem explicar o motivo para a loja?')) return;
    setBusy(true);
    try { await decide(c.id, s, note); toast.success(s === 'approved' ? 'Cupom aprovado. A loja foi avisada.' : 'Pedido recusado. A loja foi avisada.'); }
    catch (err: any) { toast.error(err.message); setBusy(false); }
  };
  const price = c.item_price ?? 0;
  return (
    <div className="bg-white rounded-2xl shadow-sm p-4 border-l-4 border-[#d90b12] space-y-2.5">
      <div>
        <p className="font-bold text-[#1a1a1a]">{c.restaurant_name}</p>
        <p className="text-sm text-[#555]">{c.item_name} · de {brl(price)} por <b className="text-[#d90b12]">{brl(price * 0.9)}</b></p>
        <p className="text-[11px] text-[#888]">5 unidades · custo máximo para o Pá Pum: {brl(price * 0.1 * 5)} · pedido em {new Date(c.requested_at).toLocaleDateString('pt-BR')}</p>
      </div>
      <input value={note} onChange={e => setNote(e.target.value)} placeholder="Mensagem para a loja (opcional)"
        className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#d90b12]" />
      <div className="flex gap-2">
        <button onClick={() => act('approved')} disabled={busy} className="flex-1 h-10 rounded-xl bg-[#1b7a3a] text-white text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"><Check size={15} /> Aprovar</button>
        <button onClick={() => act('rejected')} disabled={busy} className="h-10 px-4 rounded-xl bg-gray-100 text-[#555] text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"><X size={15} /> Recusar</button>
      </div>
    </div>
  );
}
