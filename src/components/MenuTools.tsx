import { useMemo, useState } from 'react';
import { Percent, X, ArrowUp, ArrowDown, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase, type MenuItem } from '../lib/supabase';

export const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/** "Só sáb", "Seg a Sex", "Dom, Qua"… (null = todos os dias). */
export function weekdaysLabel(days?: number[] | null) {
  if (!days?.length || days.length === 7) return null;
  const s = [...days].sort();
  if (s.join() === '1,2,3,4,5') return 'Seg a Sex';
  if (s.join() === '0,6') return 'Fim de semana';
  return (s.length === 1 ? 'Só ' : '') + s.map(d => WEEKDAYS[d]).join(', ');
}
export const hhmm = (t?: string | null) => (t ? t.slice(0, 5) : '');
export function timeLabel(from?: string | null, until?: string | null) {
  if (!from && !until) return null;
  return `${hhmm(from) || '00:00'}–${hhmm(until) || '23:59'}`;
}
/** O item está dentro do horário dele agora? (sem horário = sempre) */
export function inTimeWindow(it: { time_from?: string | null; time_until?: string | null }, now = new Date()) {
  if (!it.time_from && !it.time_until) return true;
  const cur = now.getHours() * 60 + now.getMinutes();
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const a = it.time_from ? m(it.time_from) : 0, b = it.time_until ? m(it.time_until) : 24 * 60;
  return a <= b ? cur >= a && cur < b : cur >= a || cur < b; // atravessa a meia-noite
}

export function WeekdayPicker({ value, onChange }: { value: number[] | null; onChange: (v: number[] | null) => void }) {
  const all = !value || value.length === 7;
  const toggle = (d: number) => {
    const cur = all ? [0, 1, 2, 3, 4, 5, 6] : value!;
    const next = cur.includes(d) ? cur.filter(x => x !== d) : [...cur, d].sort();
    if (!next.length) { toast.error('Escolha pelo menos um dia.'); return; }
    onChange(next.length === 7 ? null : next);
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      {WEEKDAYS.map((w, d) => {
        const on = all || value!.includes(d);
        return (
          <button key={w} type="button" onClick={() => toggle(d)} aria-pressed={on}
            className={`w-11 h-9 rounded-lg text-xs font-bold border transition-colors ${on ? 'bg-[#d90b12] border-[#d90b12] text-white' : 'bg-white border-gray-200 text-[#999]'}`}>{w}</button>
        );
      })}
      {!all && <button type="button" onClick={() => onChange(null)} className="text-xs text-[#d90b12] font-semibold px-2">Todos os dias</button>}
    </div>
  );
}

/** Copia um item com todos os complementos. Nome ganha " (cópia)". */
export async function duplicateMenuItem(item: MenuItem, createItem: (v: any) => Promise<MenuItem>) {
  const { id, restaurant_id, created_at, sort_order, ...rest } = item as any;
  const copy = await createItem({ ...rest, name: `${item.name} (cópia)` });
  const { data: groups } = await supabase.from('menu_option_groups').select('*').eq('menu_item_id', id).order('sort_order');
  for (const g of groups ?? []) {
    const { id: gid, created_at: _c, menu_item_id: _m, ...gRest } = g as any;
    const { data: ng, error } = await supabase.from('menu_option_groups').insert({ ...gRest, menu_item_id: copy.id }).select('id').single();
    if (error || !ng) continue;
    const { data: opts } = await supabase.from('menu_options').select('*').eq('group_id', gid);
    if (opts?.length) {
      await supabase.from('menu_options').insert(opts.map((o: any) => { const { id: _i, created_at: _d, group_id: _g, ...oRest } = o; return { ...oRest, group_id: ng.id }; }));
    }
  }
  return copy;
}

/** Reajuste de preços em massa: % ou R$, para cima ou para baixo, em tudo ou numa categoria. */
export function BulkPriceDialog({ items, onClose, onDone }: { items: MenuItem[]; onClose: () => void; onDone: () => void }) {
  const cats = useMemo(() => [...new Set(items.map(i => i.category))], [items]);
  const [scope, setScope] = useState('__all');
  const [mode, setMode] = useState<'pct' | 'brl'>('pct');
  const [dir, setDir] = useState<1 | -1>(1);
  const [value, setValue] = useState('10');
  const [round, setRound] = useState(true);
  const [busy, setBusy] = useState(false);

  const v = Number(value.replace(',', '.'));
  const target = items.filter(i => scope === '__all' || i.category === scope);
  const newPrice = (p: number) => {
    let n = mode === 'pct' ? p * (1 + dir * v / 100) : p + dir * v;
    n = Math.max(0.5, n);
    if (round) n = Math.ceil((n + 0.01) * 2) / 2 - 0.01; // sobe para o próximo ,49 ou ,99
    return Math.round(n * 100) / 100;
  };
  const fmt = (n: number) => `R$ ${n.toFixed(2).replace('.', ',')}`;

  async function apply() {
    if (!(v > 0)) { toast.error('Informe um valor maior que zero.'); return; }
    if (!confirm(`Alterar o preço de ${target.length} ite${target.length === 1 ? 'm' : 'ns'}?`)) return;
    setBusy(true);
    const res = await Promise.all(target.map(i => supabase.from('menu_items').update({ price: newPrice(Number(i.price)) }).eq('id', i.id)));
    setBusy(false);
    if (res.some(r => r.error)) toast.error('Alguns preços não foram alterados. Tente de novo.');
    else toast.success(`${target.length} preço${target.length === 1 ? '' : 's'} atualizado${target.length === 1 ? '' : 's'}!`);
    onDone(); onClose();
  }

  const sel = 'border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[#d90b12] bg-white';
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="font-black text-[#1a1a1a] flex items-center gap-2"><Percent size={18} className="text-[#d90b12]" /> Ajustar preços</h3>
          <button onClick={onClose} aria-label="Fechar" className="text-[#aaa]"><X size={20} /></button>
        </div>
        <div>
          <p className="text-xs font-semibold text-[#555] mb-1">Quais itens</p>
          <select value={scope} onChange={e => setScope(e.target.value)} className={`${sel} w-full`}>
            <option value="__all">Todos ({items.length})</option>
            {cats.map(c => <option key={c} value={c}>{c} ({items.filter(i => i.category === c).length})</option>)}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setDir(1)} className={`flex items-center justify-center gap-1 rounded-xl border-2 py-2.5 text-sm font-bold ${dir === 1 ? 'border-[#d90b12] bg-[#fff3cc] text-[#d90b12]' : 'border-gray-200 text-[#777]'}`}><ArrowUp size={15} /> Aumentar</button>
          <button type="button" onClick={() => setDir(-1)} className={`flex items-center justify-center gap-1 rounded-xl border-2 py-2.5 text-sm font-bold ${dir === -1 ? 'border-[#d90b12] bg-[#fff3cc] text-[#d90b12]' : 'border-gray-200 text-[#777]'}`}><ArrowDown size={15} /> Diminuir</button>
        </div>
        <div className="flex gap-2">
          <input value={value} onChange={e => setValue(e.target.value.replace(/[^0-9.,]/g, ''))} inputMode="decimal" className={`${sel} flex-1`} />
          <select value={mode} onChange={e => setMode(e.target.value as any)} className={sel}>
            <option value="pct">%</option><option value="brl">R$</option>
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm text-[#555]">
          <input type="checkbox" checked={round} onChange={e => setRound(e.target.checked)} className="w-4 h-4 accent-[#d90b12]" />
          Arredondar para ,49 ou ,99
        </label>
        {v > 0 && target.length > 0 && (
          <div className="rounded-xl bg-[#f7f5f0] p-3 space-y-1 max-h-40 overflow-y-auto">
            <p className="text-[11px] font-bold uppercase text-[#999]">Prévia</p>
            {target.slice(0, 8).map(i => (
              <p key={i.id} className="text-xs flex justify-between gap-2">
                <span className="truncate text-[#444]">{i.name}</span>
                <span className="shrink-0"><s className="text-[#aaa]">{fmt(Number(i.price))}</s> → <b className="text-[#d90b12]">{fmt(newPrice(Number(i.price)))}</b></span>
              </p>
            ))}
            {target.length > 8 && <p className="text-[11px] text-[#999]">e mais {target.length - 8}…</p>}
          </div>
        )}
        <button onClick={apply} disabled={busy || !target.length}
          className="w-full flex items-center justify-center gap-2 bg-[#d90b12] text-white font-bold rounded-xl py-3 disabled:opacity-60">
          {busy && <Loader2 size={16} className="animate-spin" />} Aplicar em {target.length} ite{target.length === 1 ? 'm' : 'ns'}
        </button>
      </div>
    </div>
  );
}
