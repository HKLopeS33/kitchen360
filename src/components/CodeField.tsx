import { useEffect, useState } from 'react';
import { Ticket, X } from 'lucide-react';
import { checkCode, cleanCode, type AppliedCode } from '../helpers/discountCodes';

/** Carrinho: campo do cupom. O banco confere de novo ao fechar o pedido. */
export function CodeField({ restaurantId, subtotal, applied, onChange, note }: {
  restaurantId: string | null; subtotal: number; applied: AppliedCode | null; onChange: (c: AppliedCode | null) => void; note?: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setError(''); }, [text]);

  const apply = async () => {
    if (!restaurantId || busy) return;
    if (!text) { setError('Digite o código do cupom.'); return; }
    setBusy(true); setError('');
    try { onChange(await checkCode(text, restaurantId, subtotal)); setText(''); setOpen(false); }
    catch (err: any) { setError(err.message); }
    finally { setBusy(false); }
  };

  if (applied) {
    return (
      <div className="rounded-2xl border border-dashed border-[#1b7a3a] bg-[#f1faf4] pl-4 pr-1.5 py-1.5 flex items-center gap-2.5">
        <Ticket size={18} className="text-[#1b7a3a] shrink-0" />
        <p className="flex-1 min-w-0 text-sm text-[#1a1a1a]"><b className="break-all">{applied.code}</b>{note && <span className="block text-xs text-[#7a5300]">{note}</span>}</p>
        <button type="button" onClick={() => onChange(null)} aria-label="Tirar o cupom" className="w-11 h-11 flex items-center justify-center text-[#666] shrink-0"><X size={18} /></button>
      </div>
    );
  }
  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className="min-h-11 flex items-center gap-2 text-sm font-bold text-[#d90b12]"><Ticket size={17} /> Tenho um cupom</button>;
  }
  return (
    <div>
      <label htmlFor="cupom" className="block text-sm font-semibold text-[#333] mb-1.5">Cupom de desconto</label>
      <div className="flex gap-2">
        <input id="cupom" autoFocus value={text} onChange={e => setText(cleanCode(e.target.value))} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void apply(); } }}
          placeholder="Digite o código" autoCapitalize="characters" autoComplete="off" aria-invalid={!!error} aria-describedby={error ? 'cupom-erro' : undefined}
          className="flex-1 min-w-0 h-12 border border-gray-200 rounded-xl px-4 text-base font-bold tracking-wide outline-none focus:border-[#d90b12] placeholder:font-normal placeholder:tracking-normal" />
        <button type="button" onClick={() => void apply()} disabled={busy} className="h-12 px-5 rounded-xl bg-[#1a1a1a] text-white text-sm font-bold disabled:opacity-50">{busy ? 'Conferindo…' : 'Aplicar'}</button>
      </div>
      {error && <p id="cupom-erro" role="alert" className="mt-1.5 text-sm text-[#b8070d]">{error}</p>}
    </div>
  );
}
