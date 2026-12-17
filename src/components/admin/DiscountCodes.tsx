import { useEffect, useState } from 'react';
import { Gift, Pencil, Plus, Ticket, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../lib/supabase';
import { pct } from '../../helpers/useCoupons';
import { cleanCode, useDiscountCodes, useFirstOrderSettings, type DiscountCode, type DiscountCodeInput } from '../../helpers/discountCodes';

const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;
const num = (s: string) => (s.trim() === '' ? NaN : Number(s.trim().replace(',', '.')));
const str = (n: number) => String(n).replace('.', ',');
const field = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-bold outline-none focus:border-[#d90b12] bg-white mt-1';
const lbl = 'text-xs text-[#666] font-semibold';

function Switch({ on, onClick, label, disabled }: { on: boolean; onClick: () => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onClick} disabled={disabled}
      className={`relative w-12 h-7 rounded-full shrink-0 transition-colors disabled:opacity-50 ${on ? 'bg-[#1b7a3a]' : 'bg-gray-300'}`}>
      <span className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
    </button>
  );
}

/** Desconto automático de primeiro pedido: liga, desliga e muda os valores. */
export function FirstOrderCard() {
  const { value, failed, save } = useFirstOrderSettings();
  const [percent, setPercent] = useState('10');
  const [max, setMax] = useState('15');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (value) { if (value.percent > 0) setPercent(str(value.percent)); setMax(str(value.max)); } }, [value]);
  const on = !!value && value.percent > 0;
  const changed = on && (num(percent) !== value.percent || num(max) !== value.max);

  const apply = async (turnOn: boolean) => {
    const p = num(percent), m = num(max);
    if (turnOn && !(p >= 1 && p <= 50)) { toast.error('O desconto precisa ser de 1% a 50%.'); return; }
    if (turnOn && !(m >= 1 && m <= 200)) { toast.error('O limite precisa ser de R$ 1 a R$ 200.'); return; }
    setBusy(true);
    try {
      await save(turnOn ? p : 0, m >= 1 && m <= 200 ? m : value!.max);
      toast.success(turnOn ? `Primeiro pedido com ${pct(p)} de desconto, até ${brl(m)}.` : 'Desconto de primeiro pedido desligado.');
    } catch (err: any) { toast.error(err.message); }
    finally { setBusy(false); }
  };

  return (
    <section className="bg-white rounded-2xl shadow-sm p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-[#1a1a1a] flex items-center gap-2"><Gift size={15} className="text-[#d90b12]" /> Desconto no primeiro pedido</h3>
          <p className="text-xs text-[#666] mt-0.5">
            {failed ? 'Não foi possível carregar. Atualize a página.' : !value ? '…' : on
              ? `Ligado: ${pct(value.percent)}, até ${brl(value.max)}. Entra sozinho no carrinho, sem código.`
              : 'Desligado. Ao ligar, entra sozinho no carrinho de quem nunca pediu.'}
          </p>
        </div>
        <Switch on={on} label="Desconto no primeiro pedido" disabled={busy || !value} onClick={() => void apply(!on)} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className={lbl}>Desconto (%)<input value={percent} onChange={e => setPercent(e.target.value)} inputMode="decimal" className={field} /></label>
        <label className={lbl}>Limite (R$)<input value={max} onChange={e => setMax(e.target.value)} inputMode="decimal" className={field} /></label>
      </div>
      {changed && <button onClick={() => void apply(true)} disabled={busy} className="w-full h-10 rounded-xl bg-[#d90b12] text-white text-sm font-bold disabled:opacity-50">{busy ? 'Salvando…' : 'Salvar alteração'}</button>}
    </section>
  );
}

/** Situação do cupom para o admin. */
function codeState(c: DiscountCode) {
  if (!c.active) return { label: 'Desativado', cls: 'bg-gray-100 text-[#555]' };
  if (c.ends_at && new Date(c.ends_at) <= new Date()) return { label: 'Vencido', cls: 'bg-gray-100 text-[#555]' };
  if (c.uses_total != null && c.used >= c.uses_total) return { label: 'Esgotado', cls: 'bg-[#fff4d6] text-[#7a5300]' };
  return { label: 'Ativo', cls: 'bg-[#e6f6ea] text-[#1b7a3a]' };
}

/** Cupons com código: criar, alterar, desativar e apagar. */
export function DiscountCodes() {
  const { codes, loading, missing, failed, save, setActive, remove } = useDiscountCodes();
  const [editing, setEditing] = useState<DiscountCode | 'new' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (id: string, fn: () => Promise<void>, ok: string) => {
    setBusy(id);
    try { await fn(); toast.success(ok); } catch (err: any) { toast.error(err.message); } finally { setBusy(null); }
  };

  return (
    <section className="bg-white rounded-2xl shadow-sm p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-[#1a1a1a] flex items-center gap-2"><Ticket size={15} className="text-[#d90b12]" /> Cupons com código</h3>
          <p className="text-xs text-[#666] mt-0.5">O cliente digita no carrinho. O PaPum paga, e a loja recebe o valor como crédito na mensalidade.</p>
        </div>
        {!missing && !failed && !loading && editing !== 'new' && (
          <button onClick={() => setEditing('new')} className="shrink-0 h-10 px-3.5 rounded-xl bg-[#d90b12] text-white text-sm font-bold flex items-center gap-1.5"><Plus size={16} /> Criar cupom</button>
        )}
      </div>

      {editing === 'new' && <CodeForm save={v => save(v)} onClose={() => setEditing(null)} />}

      {missing ? <p className="text-sm text-[#555]">Para ativar, rode o arquivo <b>supabase-cupom-codigo.sql</b> no SQL Editor do Supabase.</p>
        : failed ? <p className="text-sm text-[#b8070d]">{failed}</p>
        : loading ? <div className="h-16 rounded-xl bg-gray-100 animate-pulse" />
        : codes.length === 0 ? editing !== 'new' && <p className="text-sm text-[#777] text-center py-3">Nenhum cupom criado ainda.</p>
        : (
          <ul className="divide-y divide-gray-100">
            {codes.map(c => {
              const st = codeState(c);
              if (editing !== 'new' && editing?.id === c.id) return <li key={c.id} className="py-3"><CodeForm code={c} save={v => save(v, c.id)} onClose={() => setEditing(null)} /></li>;
              return (
                <li key={c.id} className="py-3 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2"><b className="text-base text-[#1a1a1a] tracking-wide break-all">{c.code}</b><span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span></p>
                      <p className="text-xs text-[#555] mt-0.5">
                        {[`${pct(c.percent)}, até ${brl(c.max_discount)}`, c.restaurant_id ? `só em ${c.restaurant_name ?? 'uma loja'}` : 'todas as lojas',
                          c.min_order > 0 && `pedido mínimo ${brl(c.min_order)}`, c.first_order_only && 'só primeiro pedido',
                          `${c.per_client}x por cliente`, c.ends_at && `até ${new Date(c.ends_at).toLocaleDateString('pt-BR')}`].filter(Boolean).join(' · ')}
                      </p>
                      <p className="text-xs text-[#777] mt-0.5">{c.used}{c.uses_total != null ? ` de ${c.uses_total}` : ''} usados · custo do PaPum: {brl(c.cost)}</p>
                    </div>
                    <Switch on={c.active} label={`Cupom ${c.code} ativo`} disabled={busy === c.id}
                      onClick={() => void run(c.id, () => setActive(c.id, !c.active), c.active ? `Cupom ${c.code} desativado.` : `Cupom ${c.code} ativado.`)} />
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => setEditing(c)} className="h-9 px-3 rounded-lg border border-gray-200 text-xs font-bold text-[#444] flex items-center gap-1.5"><Pencil size={13} /> Alterar</button>
                    {c.used === 0 && <button disabled={busy === c.id} onClick={() => { if (confirm(`Apagar o cupom ${c.code}?`)) void run(c.id, () => remove(c.id), `Cupom ${c.code} apagado.`); }}
                      className="h-9 px-3 rounded-lg border border-gray-200 text-xs font-bold text-[#b8070d] flex items-center gap-1.5 disabled:opacity-50"><Trash2 size={13} /> Apagar</button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
    </section>
  );
}

function CodeForm({ code, save, onClose }: { code?: DiscountCode; save: (v: DiscountCodeInput) => Promise<void>; onClose: () => void }) {
  const [stores, setStores] = useState<{ id: string; name: string }[]>([]);
  const [f, setF] = useState({
    code: code?.code ?? '', percent: str(code?.percent ?? 10), max: str(code?.max_discount ?? 15), min: code?.min_order ? str(code.min_order) : '',
    store: code?.restaurant_id ?? '', first: code?.first_order_only ?? false, uses: code ? (code.uses_total == null ? '' : String(code.uses_total)) : '50',
    each: String(code?.per_client ?? 1), ends: code?.ends_at ? new Date(code.ends_at).toLocaleDateString('en-CA') : '',
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(v => ({ ...v, [k]: e.target.value }));
  useEffect(() => {
    void supabase.from('restaurants').select('id, name').order('name').then(({ data }) => setStores((data ?? []) as { id: string; name: string }[]));
  }, []);

  const p = num(f.percent), m = num(f.max), min = f.min.trim() ? num(f.min) : 0, uses = f.uses.trim() ? num(f.uses) : null, each = num(f.each);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const int = (n: number, a: number, b: number) => Number.isInteger(n) && n >= a && n <= b;
    const err = f.code.length < 3 ? 'O código precisa ter de 3 a 20 letras ou números.'
      : !(p >= 1 && p <= 50) ? 'O desconto precisa ser de 1% a 50%.'
      : !(m >= 1 && m <= 200) ? 'O limite precisa ser de R$ 1 a R$ 200.'
      : !(min >= 0 && min <= 9999) ? 'Confira o pedido mínimo.'
      : uses != null && !int(uses, 1, 100000) ? 'A quantidade precisa ser um número inteiro, ou vazia para não ter limite.'
      : !int(each, 1, 100) ? 'Informe quantas vezes cada cliente pode usar.'
      : f.ends && new Date(`${f.ends}T23:59:59`) <= new Date() && f.ends !== (code?.ends_at ? new Date(code.ends_at).toLocaleDateString('en-CA') : '') ? 'Escolha uma validade a partir de hoje.' : '';
    if (err) { toast.error(err); return; }
    setBusy(true);
    try {
      await save({ code: f.code, percent: p, max_discount: m, min_order: min, restaurant_id: f.store || null, first_order_only: f.first,
        uses_total: uses, per_client: each, ends_at: f.ends ? new Date(`${f.ends}T23:59:59`).toISOString() : null, active: code?.active ?? true });
      toast.success(code ? `Cupom ${f.code} alterado.` : `Cupom ${f.code} criado. Já pode divulgar.`);
      onClose();
    } catch (x: any) { toast.error(x.message); setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="rounded-2xl bg-[#f7f5f0] p-3.5 space-y-3">
      <label className={`block ${lbl}`}>Código
        <input value={f.code} onChange={e => setF(v => ({ ...v, code: cleanCode(e.target.value) }))} readOnly={!!code && code.used > 0} placeholder="Ex: PAPUM10" autoCapitalize="characters" autoComplete="off"
          className={`${field} tracking-wide read-only:bg-gray-100 read-only:text-[#777]`} />
        {!!code && code.used > 0 && <span className="font-normal">O código não muda depois de usado.</span>}
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className={lbl}>Desconto (%)<input value={f.percent} onChange={set('percent')} inputMode="decimal" className={field} /></label>
        <label className={lbl}>Limite do desconto (R$)<input value={f.max} onChange={set('max')} inputMode="decimal" className={field} /></label>
        <label className={lbl}>Quantidade de usos<input value={f.uses} onChange={set('uses')} inputMode="numeric" placeholder="Sem limite" className={field} /></label>
        <label className={lbl}>Usos por cliente<input value={f.each} onChange={set('each')} inputMode="numeric" className={field} /></label>
        <label className={lbl}>Pedido mínimo (R$)<input value={f.min} onChange={set('min')} inputMode="decimal" placeholder="Sem mínimo" className={field} /></label>
        <label className={lbl}>Válido até<input type="date" value={f.ends} onChange={set('ends')} className={`${field} min-w-0`} /></label>
      </div>
      <label className={`block ${lbl}`}>Onde vale
        <select value={f.store} onChange={set('store')} className={field}>
          <option value="">Todas as lojas</option>
          {stores.map(s => <option key={s.id} value={s.id}>Só em {s.name}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-2.5 text-sm font-semibold text-[#333] min-h-10">
        <input type="checkbox" checked={f.first} onChange={e => setF(v => ({ ...v, first: e.target.checked }))} className="w-5 h-5 accent-[#d90b12]" /> Só no primeiro pedido do cliente
      </label>
      <p className="text-xs text-[#555]">{uses != null && m > 0 && uses > 0 ? <>Custo máximo para o PaPum: <b>{brl(uses * m)}</b>.</> : 'Sem limite de usos, o custo para o PaPum também fica sem limite.'}</p>
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="flex-1 h-11 rounded-xl bg-[#d90b12] text-white text-sm font-bold disabled:opacity-50">{busy ? 'Salvando…' : code ? 'Salvar alteração' : 'Criar cupom'}</button>
        <button type="button" onClick={onClose} disabled={busy} className="h-11 px-4 rounded-xl bg-white border border-gray-200 text-sm font-semibold text-[#555]">Voltar</button>
      </div>
    </form>
  );
}
