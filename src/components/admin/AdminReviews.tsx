import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Trash2, ExternalLink, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Stars } from '../Stars';
import { useAdminReviews, type AdminReview } from '../../helpers/useReviews';

/** Avaliações para o admin verificar (notas baixas primeiro). */
export function AdminReviews({ phones }: { phones: Record<string, string | undefined> }) {
  const [onlyLow, setOnlyLow] = useState(true);
  const { reviews, isLoading, error, markChecked, remove } = useAdminReviews(onlyLow);

  if (error === 'missing') {
    return (
      <div className="bg-white rounded-2xl shadow-sm p-5 text-sm text-[#555]">
        Para ativar as avaliações, rode o arquivo <b>supabase-reviews-admin.sql</b> no SQL Editor do Supabase.
      </div>
    );
  }

  if (error) {
    return <div className="bg-white rounded-2xl shadow-sm p-5 text-sm text-[#555]">Não foi possível carregar as avaliações agora. Tente de novo em instantes.</div>;
  }

  const open = reviews.filter(r => r.rating <= 2 && r.admin_status === 'new').length;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        {([[true, 'Notas baixas (1–2★)'], [false, 'Todas']] as const).map(([v, label]) => (
          <button key={label} onClick={() => setOnlyLow(v)}
            className={`h-9 px-4 rounded-full text-sm font-semibold transition-colors ${onlyLow === v ? 'bg-[#d90b12] text-white' : 'bg-white text-[#555] shadow-sm hover:bg-[#fff7dc]'}`}>
            {label}
          </button>
        ))}
        {open > 0 && <span className="ml-auto text-xs font-semibold text-[#d90b12]">{open} a verificar</span>}
      </div>

      {isLoading ? (
        <div className="space-y-2">{[1, 2, 3].map(i => <div key={i} className="h-24 rounded-2xl bg-white animate-pulse" />)}</div>
      ) : reviews.length === 0 ? (
        <div className="bg-white rounded-2xl shadow-sm p-8 text-center text-sm text-[#888]">
          {onlyLow ? 'Nenhuma avaliação baixa. 🎉' : 'Nenhuma avaliação ainda.'}
        </div>
      ) : (
        reviews.map(r => <ReviewCard key={r.id} r={r} phone={phones[r.restaurant_id]} onCheck={markChecked} onRemove={remove} />)
      )}
    </div>
  );
}

function ReviewCard({ r, phone, onCheck, onRemove }: {
  r: AdminReview; phone?: string;
  onCheck: (id: string, note: string) => Promise<void>; onRemove: (id: string) => Promise<void>;
}) {
  const [note, setNote] = useState(r.admin_note ?? '');
  const [busy, setBusy] = useState(false);
  const pending = r.rating <= 2 && r.admin_status === 'new';
  const wa = phone ? `https://wa.me/55${phone.replace(/\D/g, '').replace(/^55/, '')}?text=${encodeURIComponent(
    `Olá! Aqui é da equipe Pá Pum. Recebemos uma avaliação de ${r.rating} estrela(s) no pedido #${r.order_number ?? ''}${r.comment ? `: "${r.comment}"` : ''}. Podemos conversar sobre o que aconteceu?`)}` : null;

  const check = async () => {
    setBusy(true);
    try { await onCheck(r.id, note); toast.success('Marcada como verificada.'); }
    catch (err: any) { toast.error(err.message); }
    finally { setBusy(false); }
  };
  const del = async () => {
    if (!confirm('Excluir esta avaliação? Use só para avaliações falsas ou ofensivas. A nota da loja é recalculada.')) return;
    setBusy(true);
    try { await onRemove(r.id); toast.success('Avaliação excluída.'); }
    catch (err: any) { toast.error(err.message); setBusy(false); }
  };

  return (
    <div className={`bg-white rounded-2xl shadow-sm p-4 border-l-4 ${pending ? 'border-[#d90b12]' : r.rating <= 2 ? 'border-[#f2cf73]' : 'border-transparent'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link to={`/restaurantes/${r.restaurant_id}`} className="text-sm font-bold text-[#1a1a1a] hover:underline inline-flex items-center gap-1">
            {r.restaurant_name} <ExternalLink size={11} className="text-[#999]" />
          </Link>
          <p className="text-[11px] text-[#888]">
            {r.client_name} · pedido #{r.order_number ?? '—'} · {new Date(r.created_at).toLocaleDateString('pt-BR')}
          </p>
        </div>
        <Stars value={r.rating} size={14} />
      </div>
      {r.tags?.length > 0 && <p className="text-xs text-[#666] mt-2">{r.tags.join(' · ')}</p>}
      {r.comment && <p className="text-sm text-[#333] mt-1.5">"{r.comment}"</p>}

      {r.rating <= 2 && (
        r.admin_status === 'checked' ? (
          <p className="mt-2 text-xs text-[#1b7a3a] flex items-center gap-1"><CheckCircle2 size={12} /> Verificada{r.admin_note ? `: ${r.admin_note}` : ''}</p>
        ) : (
          <div className="mt-3 space-y-2">
            <input value={note} onChange={e => setNote(e.target.value)} placeholder="Anotação (ex.: falei com a loja, entregador atrasou)"
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#d90b12]" />
            <div className="flex flex-wrap gap-2">
              <button onClick={check} disabled={busy}
                className="h-9 px-3 rounded-xl bg-[#1b7a3a] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50">
                <CheckCircle2 size={14} /> Marcar como verificada
              </button>
              {wa && (
                <a href={wa} target="_blank" rel="noreferrer"
                  className="h-9 px-3 rounded-xl bg-[#e6f6ea] text-[#1b7a3a] text-xs font-bold flex items-center gap-1.5">
                  <MessageCircle size={14} /> Falar com a loja
                </a>
              )}
            </div>
          </div>
        )
      )}
      <div className="mt-2 flex justify-end">
        <button onClick={del} disabled={busy} className="text-[11px] text-[#aaa] hover:text-red-500 inline-flex items-center gap-1">
          <Trash2 size={11} /> Excluir
        </button>
      </div>
    </div>
  );
}
