import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { parseMoney } from '../helpers/orderKind';

const field = 'mt-1.5 w-full h-12 px-3 rounded-xl border border-gray-300 text-[15px] font-normal outline-none focus:border-[#d90b12]';

/** Item com valor livre, fora do cardápio (só no pedido de balcão). Com `name` fixo, só muda o valor. */
export function CustomItemSheet({ fixed, price: initial, onClose, onSave }: {
  fixed?: string; price?: number; onClose: () => void; onSave: (p: { name: string; price: number; note: string }) => void;
}) {
  const [name, setName] = useState(fixed ?? 'Marmita personalizada');
  const [price, setPrice] = useState(initial ? initial.toFixed(2).replace('.', ',') : '');
  const [note, setNote] = useState('');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  function save(e: React.FormEvent) {
    e.preventDefault();
    const n = parseMoney(price);
    if (!name.trim()) { toast.error('Informe o nome do item.'); return; }
    if (!(n > 0 && n <= 9999)) { toast.error('Informe o valor do item.'); document.getElementById('custom-price')?.focus(); return; }
    onSave({ name: name.trim(), price: n, note: note.trim() });
  }
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <form role="dialog" aria-modal="true" aria-labelledby="custom-title" onSubmit={save} onClick={e => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 id="custom-title" className="text-lg font-bold text-[#1a1a1a] min-w-0">{fixed ? `Mudar valor: ${fixed}` : 'Item com outro valor'}</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="w-10 h-10 shrink-0 rounded-full bg-[#f3f0ea] flex items-center justify-center text-[#444]"><X size={18} /></button>
        </div>
        {!fixed && (
          <label className="block text-sm font-semibold text-[#333]">Nome do item
            <input value={name} onChange={e => setName(e.target.value.slice(0, 80))} className={field} />
          </label>
        )}
        <label className="block text-sm font-semibold text-[#333]">Valor de cada um (R$)
          <input id="custom-price" autoFocus inputMode="decimal" autoComplete="off" placeholder="25,00" value={price}
            onFocus={e => e.target.select()} onChange={e => setPrice(e.target.value.replace(/[^0-9.,]/g, '').slice(0, 8))} className={field} />
        </label>
        {!fixed && (
          <label className="block text-sm font-semibold text-[#333]">O que vai nela (opcional)
            <textarea value={note} rows={2} placeholder="Ex.: 3 carnes, baião e macarrão" onChange={e => setNote(e.target.value.slice(0, 200))}
              className={`${field} h-auto py-2.5 resize-none`} />
          </label>
        )}
        <button type="submit" className="w-full h-12 rounded-2xl bg-[#d90b12] hover:bg-[#b8070d] text-white font-bold">{fixed ? 'Salvar valor' : 'Adicionar ao pedido'}</button>
      </form>
    </div>
  );
}
