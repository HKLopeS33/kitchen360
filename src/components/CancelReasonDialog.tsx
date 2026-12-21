import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { X } from 'lucide-react';

/* Motivo do cancelamento: a loja escolhe antes de cancelar e o cliente vê
   no acompanhamento, no aviso do celular e no WhatsApp. */

const REASONS = [
  'Item em falta',
  'Loja sem condições de atender agora',
  'Endereço fora da área de entrega',
  'Cliente pediu para cancelar',
  'Não conseguimos falar com o cliente',
  'Problema no pagamento',
];
const OTHER = 'Outro motivo';

/** Texto que o cliente e a loja leem (traduz os códigos automáticos). */
export function cancelReasonText(code?: string | null): string {
  if (!code) return '';
  if (code === 'auto_timeout') return 'A loja não aceitou a tempo';
  if (code === 'cliente_trocou') return 'Cliente trocou o pedido';
  if (code === 'pix_venceu') return 'O Pix venceu sem pagamento';
  return code;
}

/** Abre a janela e devolve o motivo escrito, ou null se a loja desistiu. */
export function askCancelReason(title: string, note: string): Promise<string | null> {
  return new Promise(resolve => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (v: string | null) => { resolve(v); setTimeout(() => { root.unmount(); host.remove(); }, 0); };
    root.render(<Dialog title={title} note={note} onDone={done} />);
  });
}

function Dialog({ title, note, onDone }: { title: string; note: string; onDone: (v: string | null) => void }) {
  const [pick, setPick] = useState('');
  const [detail, setDetail] = useState('');
  const doneRef = useRef(onDone);
  useEffect(() => { doneRef.current = onDone; });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') doneRef.current(null); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, []);
  const other = pick === OTHER;
  const text = other ? detail.trim() : [pick, detail.trim()].filter(Boolean).join(': ');
  const ok = !!pick && (!other || detail.trim().length >= 3);

  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/40 animate-fade-in" onClick={() => onDone(null)} />
      <div className="relative w-full sm:max-w-md max-h-[90vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col animate-slide-up">
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-2">
          <div className="min-w-0">
            <p className="font-black text-[18px] text-[#1a1a1a]">{title}</p>
            <p className="text-sm text-[#666]">Qual o motivo? O cliente vai ver.</p>
          </div>
          <button onClick={() => onDone(null)} aria-label="Fechar" className="w-10 h-10 -mr-2 -mt-1 rounded-full flex items-center justify-center text-[#666] hover:bg-gray-100"><X size={20} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 space-y-2">
          {[...REASONS, OTHER].map(r => (
            <button key={r} onClick={() => setPick(r)} aria-pressed={pick === r}
              className={`w-full min-h-12 px-4 rounded-2xl border-2 text-left text-[15px] font-bold ${pick === r ? 'border-[#d90b12] bg-[#fff8ec] text-[#d90b12]' : 'border-[#ece7dc] text-[#1a1a1a] hover:border-[#ccc]'}`}>
              {r}
            </button>
          ))}
          {pick && (
            <textarea value={detail} onChange={e => setDetail(e.target.value.slice(0, 200))} rows={2} autoFocus={other}
              placeholder={other ? 'Escreva o motivo' : 'Detalhe (opcional). Ex.: acabou o frango assado'}
              className="w-full rounded-2xl border-2 border-[#ece7dc] px-4 py-3 text-[15px] outline-none focus:border-[#d90b12]" />
          )}
          {note && <p className="text-xs text-[#666] whitespace-pre-line">{note}</p>}
        </div>
        <div className="px-5 pt-3 pb-5 safe-pb flex gap-2">
          <button onClick={() => onDone(null)} className="flex-1 h-12 rounded-2xl border-2 border-[#ece7dc] font-bold text-[#555]">Voltar</button>
          <button onClick={() => ok && onDone(text)} disabled={!ok}
            className="flex-1 h-12 rounded-2xl bg-red-600 text-white font-bold disabled:opacity-40">Cancelar pedido</button>
        </div>
      </div>
    </div>
  );
}
