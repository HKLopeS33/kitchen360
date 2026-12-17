import { useEffect, useState } from 'react';
import { Check, X, Ticket, Settings2, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { useCoupons, useCouponSettings, COUPON_STATUS, pct, splitLabel, type CouponRow, type CouponSettings } from '../../helpers/useCoupons';
import { CouponOfferForm } from './CouponOfferForm';
import { DiscountCodes, FirstOrderCard } from './DiscountCodes';

const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;

/** Pedidos de cupom das lojas: aprovar/recusar e acompanhar o uso. */
export function AdminCoupons() {
  const { coupons, loading, missing, decide, offer, edit, adminEnd } = useCoupons(null, true);
  const { settings, loaded, save } = useCouponSettings();
  const [editing, setEditing] = useState<string | null>(null);

  if (missing) {
    return <div className="bg-white rounded-2xl shadow-sm p-5 text-sm text-[#555]">Para ativar os cupons, rode o arquivo <b>supabase-coupons.sql</b> no SQL Editor do Supabase.</div>;
  }

  const pending = coupons.filter(c => c.status === 'pending');
  const others = coupons.filter(c => c.status !== 'pending');
  // Custo estimado do PaPum com os cupons ativos/encerrados (10% × unidades usadas).
  const cost = others.filter(c => c.status === 'approved' || c.status === 'finished')
    .reduce((t, c) => t + (c.item_price ?? 0) * ((c.platform_percent ?? c.percent) / 100) * c.used, 0);

  return (
    <div className="space-y-4">
      <FirstOrderCard />
      <DiscountCodes />

      <h2 className="pt-3 text-base font-black text-[#1a1a1a]">Cupons de item das lojas</h2>
      <div className="bg-white rounded-2xl shadow-sm p-4 flex items-start gap-3">
        <span className="w-10 h-10 rounded-full bg-[#fff3cc] text-[#d90b12] flex items-center justify-center shrink-0"><Ticket size={18} /></span>
        <div className="text-sm text-[#555]">
          <p className="font-bold text-[#1a1a1a]">Cupom de lançamento</p>
          Cada loja pode pedir <b>{settings.uses} cupons de {pct(settings.percent)}</b> em um item, no máximo <b>1 pedido a cada {settings.cooldownDays} dias</b>. Ao aprovar, o desconto entra no cardápio; o desconto é dividido 50/50 e, quando o pedido é entregue, a parte do PaPum vira crédito na mensalidade (máx. R$ 5 por cupom e R$ 15 por loja no mês). Só lojas com a mensalidade em dia podem pedir.
          <p className="mt-1 text-xs text-[#888]">Descontos já usados (custo do PaPum): <b>{brl(cost)}</b></p>
        </div>
      </div>

      <CouponOfferForm offer={offer} />

      {loaded && <SettingsCard settings={settings} save={save} />}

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
          <h3 className="text-sm font-bold text-[#1a1a1a] mb-2">Ativos e encerrados</h3>
          <div className="bg-white rounded-2xl shadow-sm divide-y divide-gray-50">
            {others.map(c => (
              <div key={c.id} className="px-4 py-3">
              <div className="flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-[#1a1a1a] truncate">{c.restaurant_name} · {c.item_name}</p>
                  <p className="text-[11px] text-[#888]">{c.origin === 'admin' ? 'Oferta · ' : ''}{pct(c.percent)} · {splitLabel(c)} · {c.used}/{c.uses_total} usados · {new Date(c.requested_at).toLocaleDateString('pt-BR')}{c.admin_note ? ` · ${c.admin_note}` : ''}</p>
                </div>
                <span className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full ${COUPON_STATUS[c.status].cls}`}>{COUPON_STATUS[c.status].label}</span>
              </div>
              {(c.status === 'offered' || (c.status === 'approved' && c.used < c.uses_total)) && (editing === c.id
                ? <ItemCouponForm c={c} edit={edit} onClose={() => setEditing(null)} />
                : <div className="mt-2 flex gap-2">
                    <button onClick={() => setEditing(c.id)} className="h-9 px-3 rounded-lg border border-gray-200 text-xs font-bold text-[#444] flex items-center gap-1.5"><Pencil size={13} /> Alterar</button>
                    <button onClick={async () => {
                      if (!confirm(`Encerrar o cupom de "${c.item_name}"? O item volta ao preço normal e a loja é avisada.`)) return;
                      try { await adminEnd(c.id); toast.success('Cupom encerrado. A loja foi avisada.'); } catch (err: any) { toast.error(err.message); }
                    }} className="h-9 px-3 rounded-lg border border-gray-200 text-xs font-bold text-[#b8070d] flex items-center gap-1.5"><X size={13} /> Encerrar</button>
                  </div>)}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/** Altera um cupom de item já criado. Se a conta da loja aumentar, ela precisa aceitar de novo. */
function ItemCouponForm({ c, edit, onClose }: { c: CouponRow; edit: (id: string, v: { percent: number; uses: number; platformPercent: number }) => Promise<boolean>; onClose: () => void }) {
  const str = (n: number) => String(n).replace('.', ',');
  const plat0 = c.platform_percent ?? c.percent;
  const [f, setF] = useState({ percent: str(c.percent), uses: String(c.uses_total), plat: str(plat0) });
  const [busy, setBusy] = useState(false);
  const p = Number(f.percent.replace(',', '.')), u = Number(f.uses), plat = f.plat.trim() ? Number(f.plat.replace(',', '.')) : NaN;
  const valid = p >= 1 && p <= 50 && Number.isInteger(u) && u > c.used && u <= 100 && plat >= 0 && plat <= p;
  const again = valid && c.status === 'approved' && (p - plat > c.percent - plat0 || (u > c.uses_total && p - plat > 0));
  const submit = async () => {
    if (!valid) { toast.error(`Confira: desconto de 1% a 50%, quantidade de ${c.used + 1} a 100 e a parte do PaPum até ${f.percent}%.`); return; }
    setBusy(true);
    try { const offered = await edit(c.id, { percent: p, uses: u, platformPercent: plat }); toast.success(offered ? 'Alteração enviada. A loja precisa aceitar.' : 'Cupom alterado. A loja foi avisada.'); onClose(); }
    catch (err: any) { toast.error(err.message); setBusy(false); }
  };
  const field = 'w-full mt-1 border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-bold outline-none focus:border-[#d90b12] bg-white';
  const lbl = 'text-xs text-[#666] font-semibold flex flex-col justify-end';
  return (
    <div className="mt-2.5 rounded-2xl bg-[#f7f5f0] p-3.5 space-y-3">
      <div className="grid grid-cols-3 gap-2">
        <label className={lbl}>Desconto (%)<input value={f.percent} onChange={e => setF(v => ({ ...v, percent: e.target.value }))} inputMode="decimal" className={field} /></label>
        <label className={lbl}>PaPum paga (%)<input value={f.plat} onChange={e => setF(v => ({ ...v, plat: e.target.value }))} inputMode="decimal" className={field} /></label>
        <label className={lbl}>Quantidade<input value={f.uses} onChange={e => setF(v => ({ ...v, uses: e.target.value }))} inputMode="numeric" className={field} /></label>
      </div>
      {valid && <p className="text-xs text-[#555]">PaPum paga {pct(plat)} e a loja {pct(p - plat)}.{again && <b className="text-[#7a5300]"> A conta da loja aumenta: o cupom sai do cardápio até ela aceitar.</b>}</p>}
      <div className="flex gap-2">
        <button onClick={submit} disabled={busy} className="flex-1 h-11 rounded-xl bg-[#d90b12] text-white text-sm font-bold disabled:opacity-50">{busy ? 'Salvando…' : again ? 'Enviar para a loja aceitar' : 'Salvar alteração'}</button>
        <button onClick={onClose} disabled={busy} className="h-11 px-4 rounded-xl bg-white border border-gray-200 text-sm font-semibold text-[#555]">Voltar</button>
      </div>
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
  const off = price * (c.percent / 100);
  return (
    <div className="bg-white rounded-2xl shadow-sm p-4 border-l-4 border-[#d90b12] space-y-2.5">
      <div>
        <p className="font-bold text-[#1a1a1a]">{c.restaurant_name}</p>
        <p className="text-sm text-[#555]">{c.item_name} · {pct(c.percent)} · de {brl(price)} por <b className="text-[#d90b12]">{brl(price - off)}</b></p>
        <p className="text-[11px] text-[#888]">{c.uses_total} unidades · custo máximo para o PaPum: {brl(off * c.uses_total)} · pedido em {new Date(c.requested_at).toLocaleDateString('pt-BR')}</p>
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

/** Regras do cupom: % de desconto, unidades por cupom e intervalo entre pedidos. */
function SettingsCard({ settings, save }: { settings: CouponSettings; save: (s: CouponSettings) => Promise<void> }) {
  const [form, setForm] = useState({ percent: String(settings.percent), uses: String(settings.uses), cooldown: String(settings.cooldownDays) });
  const [saving, setSaving] = useState(false);
  useEffect(() => { setForm({ percent: String(settings.percent), uses: String(settings.uses), cooldown: String(settings.cooldownDays) }); }, [settings]);

  const submit = async () => {
    const p = Number(form.percent.replace(',', '.')), u = Math.round(Number(form.uses)), d = Math.round(Number(form.cooldown));
    if (!(p >= 1 && p <= 50)) { toast.error('O desconto precisa ser de 1% a 50%.'); return; }
    if (!(u >= 1 && u <= 100)) { toast.error('A quantidade precisa ser de 1 a 100.'); return; }
    if (!(d >= 0 && d <= 365)) { toast.error('O intervalo precisa ser de 0 a 365 dias.'); return; }
    setSaving(true);
    try { await save({ percent: p, uses: u, cooldownDays: d }); toast.success('Regras do cupom salvas. Valem para os próximos pedidos.'); }
    catch (err: any) { toast.error(err.message); }
    finally { setSaving(false); }
  };
  const field = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-bold outline-none focus:border-[#d90b12]';
  return (
    <section className="bg-white rounded-2xl shadow-sm p-4 space-y-3">
      <h3 className="text-sm font-bold text-[#1a1a1a] flex items-center gap-2"><Settings2 size={15} className="text-[#e8590c]" /> Regras do cupom</h3>
      <div className="grid grid-cols-3 gap-2">
        <label className="text-xs text-[#666] font-semibold">Desconto (%)
          <input value={form.percent} onChange={e => setForm(f => ({ ...f, percent: e.target.value }))} inputMode="decimal" className={`${field} mt-1`} />
        </label>
        <label className="text-xs text-[#666] font-semibold">Cupons por loja
          <input value={form.uses} onChange={e => setForm(f => ({ ...f, uses: e.target.value }))} inputMode="numeric" className={`${field} mt-1`} />
        </label>
        <label className="text-xs text-[#666] font-semibold">Intervalo (dias)
          <input value={form.cooldown} onChange={e => setForm(f => ({ ...f, cooldown: e.target.value }))} inputMode="numeric" className={`${field} mt-1`} />
        </label>
      </div>
      <p className="text-[11px] text-[#888]">Valem para os próximos pedidos de cupom. Cupons já aprovados continuam com o desconto que tinham.</p>
      <button onClick={submit} disabled={saving} className="w-full h-10 rounded-xl bg-[#d90b12] text-white text-sm font-bold disabled:opacity-50">
        {saving ? 'Salvando…' : 'Salvar regras'}
      </button>
    </section>
  );
}
