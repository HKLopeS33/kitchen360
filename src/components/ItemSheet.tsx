import { useEffect, useMemo, useState } from 'react';
import { X, Minus, Plus, Check, Flame } from 'lucide-react';
import type { MenuItem } from '../lib/supabase';
import type { ChosenOption } from '../helpers/useCart';
import { groupRule, sizeGroupOf, type MenuOptionGroup } from '../helpers/useMenuOptions';
import { categoryEmoji } from '../helpers/useStorePage';

const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;

/**
 * "Monte o seu prato": foto, descrição, grupos de complementos (obrigatórios
 * e opcionais, com preço), observação e quantidade.
 */
export function ItemSheet({ item, groups, preset, disabled, disabledText, hot, onClose, onAdd }: {
  item: MenuItem;
  groups: MenuOptionGroup[];
  /** Tamanho já escolhido na página (id da opção). */
  preset?: string;
  disabled?: boolean;
  disabledText?: string;
  hot?: boolean;
  onClose: () => void;
  onAdd: (p: { options: ChosenOption[]; note: string; quantity: number }) => void;
}) {
  const [picked, setPicked] = useState<Record<string, string[]>>(() => {
    const g = preset ? groups.find(x => x.options.some(o => o.id === preset)) : undefined;
    return g ? { [g.id]: [preset!] } : {};
  });
  const [note, setNote] = useState('');
  const [qty, setQty] = useState(1);
  const [tried, setTried] = useState(false);
  const maxQty = Math.max(1, Math.min(99, item.stock_left ?? 99));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  const visibleGroups = groups.filter(g => g.options.some(o => o.available));

  const sizes = sizeGroupOf(visibleGroups);
  const sizeExtra = sizes?.options.find(o => o.id === picked[sizes.id]?.[0])?.price ?? 0;

  const toggle = (g: MenuOptionGroup, optId: string) => {
    setPicked(p => {
      const cur = p[g.id] ?? [];
      if (g.max_select === 1) return { ...p, [g.id]: cur[0] === optId && g.min_select === 0 ? [] : [optId] };
      if (cur.includes(optId)) return { ...p, [g.id]: cur.filter(x => x !== optId) };
      if (cur.length >= g.max_select) return p;
      return { ...p, [g.id]: [...cur, optId] };
    });
  };

  const chosen: ChosenOption[] = useMemo(() => visibleGroups.flatMap(g =>
    (picked[g.id] ?? []).map(id => g.options.find(o => o.id === id)).filter(Boolean)
      .map(o => ({ id: o!.id, group: g.name, name: o!.name, price: Number(o!.price) }))), [picked, visibleGroups]);

  const missing = visibleGroups.filter(g => (picked[g.id]?.length ?? 0) < g.min_select);
  const unit = Number(item.price) + chosen.reduce((t, o) => t + o.price, 0);

  const add = () => {
    setTried(true);
    if (disabled) return;
    if (missing.length) {
      document.getElementById(`grp-${missing[0].id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    onAdd({ options: chosen, note, quantity: qty });
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={item.name}>
      <button aria-label="Fechar" onClick={onClose} className="absolute inset-0 bg-black/45 animate-fade-in cursor-default" />
      <div className="relative w-full sm:max-w-md max-h-[92vh] bg-[#f7f5f0] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-slide-up">
        {/* Foto */}
        <div className="relative h-52 shrink-0 bg-gradient-to-br from-[#fff8e3] to-[#ffefc2]">
          {item.image_url
            ? <img src={item.image_url} alt={item.name} className="w-full h-full object-cover" />
            : <div aria-hidden className="w-full h-full flex items-center justify-center text-7xl">{categoryEmoji(item.category, item.name)}</div>}
          <button onClick={onClose} aria-label="Fechar" className="absolute top-3 right-3 w-10 h-10 rounded-full bg-white text-[#1a1a1a] shadow-md flex items-center justify-center"><X size={20} /></button>
          {hot && <span className="absolute top-3 left-3 text-[11px] font-black uppercase bg-[#fff0e6] text-[#c2410c] px-2.5 py-1 rounded-full flex items-center gap-1"><Flame size={12} /> Mais pedido</span>}
        </div>

        <div className="flex-1 overflow-y-auto">
          <div className="bg-white px-5 pt-4 pb-4">
            <h2 className="text-xl font-black text-[#1a1a1a] leading-tight">{item.name}</h2>
            {item.description && <p className="text-sm text-[#6b6b6b] mt-1">{item.description}</p>}
            <p className="mt-2 flex items-baseline gap-2">
              {sizes && !picked[sizes.id]?.length && <span className="text-sm text-[#6b6b6b]">A partir de</span>}
              <b className="text-lg text-[#d90b12]">{brl(Number(item.price) + sizeExtra)}</b>
              {item.original_price && <span className="text-sm text-[#9a9a9a] line-through">{brl(Number(item.original_price) + sizeExtra)}</span>}
            </p>
          </div>

          {visibleGroups.map(g => {
            const sel = picked[g.id] ?? [];
            const need = tried && sel.length < g.min_select;
            const full = g.max_select > 1 && sel.length >= g.max_select;
            return (
              <section key={g.id} id={`grp-${g.id}`} className="mt-2 bg-white">
                <div className={`px-5 py-3 flex items-center justify-between gap-3 sticky top-0 z-10 ${need ? 'bg-[#fdecea]' : 'bg-[#f2efe9]'}`}>
                  <div className="min-w-0">
                    <p className="font-bold text-[#1a1a1a] text-[15px]">{g.name}</p>
                    <p className={`text-xs ${need ? 'text-[#9b2c1a] font-semibold' : 'text-[#6b6b6b]'}`}>
                      {need ? `Escolha ${g.min_select === 1 ? '1 opção' : `${g.min_select} opções`} para continuar` : groupRule(g)}
                      {g.max_select > 1 && ` · ${sel.length}/${g.max_select}`}
                    </p>
                  </div>
                  {g.min_select > 0 && (
                    sel.length >= g.min_select
                      ? <span className="shrink-0 w-6 h-6 rounded-full bg-[#1b7a3a] text-white flex items-center justify-center"><Check size={14} /></span>
                      : <span className="shrink-0 text-[10px] font-black uppercase bg-[#1a1a1a] text-white px-2 py-1 rounded-md">Obrigatório</span>
                  )}
                </div>
                <ul className="divide-y divide-[#f2efe9]">
                  {g.options.filter(o => o.available).map(o => {
                    const on = sel.includes(o.id);
                    const block = !on && full;
                    return (
                      <li key={o.id}>
                        <button type="button" onClick={() => toggle(g, o.id)} disabled={block}
                          role={g.max_select === 1 ? 'radio' : 'checkbox'} aria-checked={on}
                          className="w-full px-5 py-3.5 flex items-center gap-3 text-left disabled:opacity-40">
                          <span className="flex-1 min-w-0">
                            <span className="block text-sm font-semibold text-[#1a1a1a]">{o.name}</span>
                            {g === sizes
                              ? <span className="text-xs font-semibold text-[#d90b12]">{brl(Number(item.price) + o.price)}</span>
                              : o.price > 0 && <span className="text-xs font-semibold text-[#d90b12]">+ {brl(o.price)}</span>}
                          </span>
                          <span className={`shrink-0 w-6 h-6 flex items-center justify-center border-2 transition-colors ${
                            g.max_select === 1 ? 'rounded-full' : 'rounded-md'
                          } ${on ? 'bg-[#d90b12] border-[#d90b12] text-white' : 'border-[#c9c9c9] bg-white'}`}>
                            {on && (g.max_select === 1 ? <span className="w-2.5 h-2.5 rounded-full bg-white" /> : <Check size={14} />)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}

          <div className="mt-2 bg-white px-5 py-4">
            <label htmlFor="item-note" className="block text-sm font-bold text-[#1a1a1a]">Alguma observação?</label>
            <textarea id="item-note" value={note} onChange={e => setNote(e.target.value.slice(0, 200))} rows={2}
              placeholder="Ex.: sem cebola, molho à parte…"
              className="mt-2 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[#d90b12] resize-none" />
            <p className="text-[11px] text-[#9a9a9a] text-right">{note.length}/200</p>
          </div>
        </div>

        {/* Rodapé: quantidade + adicionar */}
        <div className="bg-white border-t border-[#eeebe4] px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] flex items-center gap-3">
          <div className="flex items-center gap-1 border-[1.5px] border-[#e3e0d8] rounded-xl h-12 px-1">
            <button onClick={() => setQty(q => Math.max(1, q - 1))} aria-label="Diminuir quantidade" className="w-9 h-9 rounded-lg text-[#d90b12] flex items-center justify-center disabled:opacity-30" disabled={qty <= 1}><Minus size={16} /></button>
            <b className="w-6 text-center tabular-nums">{qty}</b>
            <button onClick={() => setQty(q => Math.min(maxQty, q + 1))} disabled={qty >= maxQty} aria-label="Aumentar quantidade" className="w-9 h-9 rounded-lg text-[#d90b12] flex items-center justify-center disabled:opacity-30"><Plus size={16} /></button>
          </div>
          <button onClick={add} disabled={disabled}
            className="flex-1 h-12 rounded-xl bg-[#d90b12] text-white font-bold flex items-center justify-between px-4 hover:bg-[#b8070d] disabled:bg-gray-300 disabled:text-gray-500">
            <span>{disabled ? (disabledText ?? 'Indisponível') : missing.length && tried ? 'Escolha as opções' : 'Adicionar'}</span>
            <span className="tabular-nums">{brl(unit * qty)}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
