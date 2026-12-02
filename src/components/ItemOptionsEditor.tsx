import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, Layers, Eye, EyeOff } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import {
  createGroup, updateGroup, deleteGroup, createOption, updateOption, deleteOption, groupRule,
  type MenuOptionGroup, type MenuOption,
} from '../helpers/useMenuOptions';

const input = 'border border-gray-200 rounded-lg px-2.5 py-2 text-sm outline-none focus:border-[#d90b12] bg-white';

/** Complementos de um item: grupos (obrigatório/opcional, mín./máx.) e opções com preço. */
export function ItemOptionsEditor({ menuItemId }: { menuItemId: string }) {
  const [groups, setGroups] = useState<MenuOptionGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('menu_option_groups')
      .select('id, menu_item_id, name, min_select, max_select, sort_order, created_at, menu_options(id, group_id, name, price, available, sort_order, created_at)')
      .eq('menu_item_id', menuItemId).order('sort_order').order('created_at');
    if (error) { setMissing(/menu_option|schema cache|does not exist|Could not find/i.test(error.message)); setLoading(false); return; }
    setGroups(((data ?? []) as any[]).map(g => ({
      ...g,
      options: [...(g.menu_options ?? [])].sort((a: any, b: any) => a.sort_order - b.sort_order || String(a.created_at).localeCompare(String(b.created_at)))
        .map((o: any) => ({ ...o, price: Number(o.price) })),
    })));
    setLoading(false);
  }, [menuItemId]);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) toast.success(ok); await load(); }
    catch (e: any) { toast.error(e.message); }
  };

  const addGroup = (kind: 'required' | 'extras') => run(() => createGroup(menuItemId, kind === 'required'
    ? { name: 'Escolha uma opção', min_select: 1, max_select: 1, sort_order: groups.length * 10 }
    : { name: 'Adicionais', min_select: 0, max_select: 5, sort_order: groups.length * 10 }));

  if (missing) {
    return <p className="text-xs text-[#7a5300] bg-[#fff3cc] rounded-xl p-3">Para usar complementos, rode o arquivo <b>supabase-addons.sql</b> no Supabase.</p>;
  }

  return (
    <div className="border border-[#f0e6cf] rounded-2xl p-4 bg-white space-y-3">
      <div>
        <p className="text-sm font-bold text-[#1a1a1a] flex items-center gap-2"><Layers size={15} className="text-[#e8590c]" /> Complementos (monte o seu)</p>
        <p className="text-xs text-[#888] mt-0.5">Ex.: "Escolha o pão" (obrigatório) ou "Adicionais" com preço (bacon +R$ 3). O cliente escolhe ao adicionar o item.</p>
      </div>

      {loading ? <div className="skeleton h-16 rounded-xl" /> : groups.map(g => (
        <GroupCard key={g.id} g={g} run={run} />
      ))}

      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => addGroup('required')} className="h-10 rounded-xl border-2 border-dashed border-[#f2cf73] text-xs font-bold text-[#7a4d00] hover:bg-[#fff9e6] flex items-center justify-center gap-1">
          <Plus size={14} /> Escolha obrigatória
        </button>
        <button type="button" onClick={() => addGroup('extras')} className="h-10 rounded-xl border-2 border-dashed border-[#f2cf73] text-xs font-bold text-[#7a4d00] hover:bg-[#fff9e6] flex items-center justify-center gap-1">
          <Plus size={14} /> Adicionais (opcional)
        </button>
      </div>
    </div>
  );
}

function GroupCard({ g, run }: { g: MenuOptionGroup; run: (fn: () => Promise<unknown>, ok?: string) => Promise<void> }) {
  const [name, setName] = useState(g.name);
  const [min, setMin] = useState(g.min_select);
  const [max, setMax] = useState(g.max_select);
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');
  useEffect(() => { setName(g.name); setMin(g.min_select); setMax(g.max_select); }, [g.name, g.min_select, g.max_select]);

  const saveRule = (mn: number, mx: number) => {
    const m = Math.max(0, Math.min(20, mn)); const x = Math.max(Math.max(1, m), Math.min(20, mx));
    setMin(m); setMax(x);
    if (m !== g.min_select || x !== g.max_select) void run(() => updateGroup(g.id, { min_select: m, max_select: x }));
  };

  const addOpt = () => {
    if (!newName.trim()) return;
    const price = Number(newPrice.replace(',', '.')) || 0;
    void run(() => createOption(g.id, { name: newName.trim(), price, sort_order: g.options.length * 10 }));
    setNewName(''); setNewPrice('');
  };

  return (
    <div className="rounded-xl border border-gray-100 bg-[#fffcf2] p-3 space-y-2.5">
      <div className="flex items-center gap-2">
        <input value={name} onChange={e => setName(e.target.value)} onBlur={() => name.trim() && name !== g.name && run(() => updateGroup(g.id, { name: name.trim() }))}
          aria-label="Nome do grupo" className={`${input} flex-1 font-semibold`} />
        <button type="button" onClick={() => confirm(`Excluir o grupo "${g.name}" e suas opções?`) && run(() => deleteGroup(g.id), 'Grupo excluído.')}
          aria-label="Excluir grupo" className="w-9 h-9 rounded-lg text-[#aaa] hover:text-red-500 hover:bg-red-50 flex items-center justify-center"><Trash2 size={15} /></button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs text-[#555]">
        <label className="inline-flex items-center gap-1.5 font-semibold">
          <input type="checkbox" checked={min > 0} onChange={e => saveRule(e.target.checked ? 1 : 0, max)} className="w-4 h-4 accent-[#d90b12]" /> Obrigatório
        </label>
        {min > 0 && (
          <label className="inline-flex items-center gap-1">mín.
            <input type="number" min={1} max={20} value={min} onChange={e => setMin(Number(e.target.value))} onBlur={() => saveRule(min, max)} className={`${input} w-14 py-1`} />
          </label>
        )}
        <label className="inline-flex items-center gap-1">máx.
          <input type="number" min={1} max={20} value={max} onChange={e => setMax(Number(e.target.value))} onBlur={() => saveRule(min, max)} className={`${input} w-14 py-1`} />
        </label>
        <span className="text-[#888]">· {groupRule({ min_select: min, max_select: max })}</span>
      </div>

      <ul className="space-y-1.5">
        {g.options.map(o => <OptionRow key={o.id} o={o} run={run} />)}
      </ul>

      <div className="flex gap-2">
        <input value={newName} onChange={e => setNewName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addOpt(); } }}
          placeholder="Nova opção (ex.: Bacon)" aria-label="Nome da nova opção" className={`${input} flex-1 min-w-0`} />
        <input value={newPrice} onChange={e => setNewPrice(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addOpt(); } }}
          placeholder="+ R$ 0,00" inputMode="decimal" aria-label="Preço da nova opção" className={`${input} w-24`} />
        <button type="button" onClick={addOpt} aria-label="Adicionar opção" className="w-10 h-10 rounded-lg bg-[#d90b12] text-white flex items-center justify-center shrink-0"><Plus size={16} /></button>
      </div>
    </div>
  );
}

function OptionRow({ o, run }: { o: MenuOption; run: (fn: () => Promise<unknown>, ok?: string) => Promise<void> }) {
  const [name, setName] = useState(o.name);
  const [price, setPrice] = useState(o.price ? o.price.toFixed(2).replace('.', ',') : '');
  return (
    <li className={`flex items-center gap-2 ${o.available ? '' : 'opacity-50'}`}>
      <input value={name} onChange={e => setName(e.target.value)} onBlur={() => name.trim() && name !== o.name && run(() => updateOption(o.id, { name: name.trim() }))}
        aria-label="Nome da opção" className={`${input} flex-1 min-w-0 py-1.5`} />
      <input value={price} onChange={e => setPrice(e.target.value)} inputMode="decimal" placeholder="grátis"
        onBlur={() => { const v = Number(price.replace(',', '.')) || 0; if (v !== o.price) void run(() => updateOption(o.id, { price: v })); }}
        aria-label="Preço da opção" className={`${input} w-24 py-1.5`} />
      <button type="button" onClick={() => run(() => updateOption(o.id, { available: !o.available }))}
        aria-label={o.available ? 'Marcar como esgotado' : 'Marcar como disponível'} title={o.available ? 'Disponível' : 'Esgotado'}
        className="w-8 h-8 rounded-lg text-[#888] hover:bg-gray-100 flex items-center justify-center">{o.available ? <Eye size={14} /> : <EyeOff size={14} />}</button>
      <button type="button" onClick={() => run(() => deleteOption(o.id))} aria-label="Excluir opção"
        className="w-8 h-8 rounded-lg text-[#aaa] hover:text-red-500 hover:bg-red-50 flex items-center justify-center"><Trash2 size={14} /></button>
    </li>
  );
}
