import { useEffect, useState } from 'react';
import { MessageSquareHeart, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { StarInput, Stars } from './Stars';
import { useOrderReview, POSITIVE_TAGS, NEGATIVE_TAGS } from '../helpers/useReviews';

/** Card "Avalie seu pedido" (aparece depois que o pedido é entregue). */
export function OrderReview({ orderId, restaurantName }: { orderId: string; restaurantName?: string }) {
  const { review, loaded, available, submit } = useOrderReview(orderId);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  // Link "Avaliar" (#avaliar) rola até aqui.
  useEffect(() => {
    if (loaded && location.hash === '#avaliar') requestAnimationFrame(() => document.getElementById('avaliar')?.scrollIntoView({ behavior: 'smooth' }));
  }, [loaded]);

  if (!loaded || !available) return null;

  if (review) {
    return (
      <div id="avaliar" className="bg-white rounded-2xl shadow-sm p-5 animate-fade-in-up">
        <p className="text-sm font-bold text-[#1a1a1a] flex items-center gap-2"><CheckCircle2 size={16} className="text-[#1b7a3a]" /> Obrigado pela avaliação!</p>
        <div className="mt-2 flex items-center gap-2"><Stars value={review.rating} size={16} /></div>
        {review.tags?.length > 0 && <p className="text-xs text-[#666] mt-2">{review.tags.join(' · ')}</p>}
        {review.comment && <p className="text-sm text-[#444] mt-2 italic">"{review.comment}"</p>}
      </div>
    );
  }

  const options = rating >= 4 ? POSITIVE_TAGS : rating > 0 ? NEGATIVE_TAGS : [];
  const toggleTag = (t: string) => setTags(ts => ts.includes(t) ? ts.filter(x => x !== t) : [...ts, t]);

  const send = async () => {
    if (!rating) { toast.error('Escolha de 1 a 5 estrelas.'); return; }
    setSending(true);
    try {
      await submit(rating, comment, tags.filter(t => options.includes(t)));
      toast.success('Avaliação enviada. Obrigado!');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div id="avaliar" className="bg-white rounded-2xl shadow-sm p-5 animate-fade-in-up scroll-mt-20">
      <h3 className="font-bold text-[#1a1a1a] flex items-center gap-2">
        <MessageSquareHeart size={18} className="text-[#e8590c]" /> Como foi seu pedido?
      </h3>
      <p className="text-xs text-[#888] mt-0.5">Sua avaliação ajuda {restaurantName ? <b>{restaurantName}</b> : 'a loja'} a melhorar e outros clientes a escolher.</p>

      <div className="mt-4"><StarInput value={rating} onChange={v => { setRating(v); setTags([]); }} /></div>

      {options.length > 0 && (
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {options.map(t => (
            <button key={t} type="button" onClick={() => toggleTag(t)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                tags.includes(t) ? 'bg-[#d90b12] text-white border-[#d90b12]' : 'bg-white text-[#555] border-gray-200 hover:border-[#f2cf73]'
              }`}>
              {t}
            </button>
          ))}
        </div>
      )}

      {rating > 0 && (
        <>
          <textarea
            value={comment}
            onChange={e => setComment(e.target.value.slice(0, 500))}
            rows={3}
            placeholder={rating <= 2 ? 'Conte o que aconteceu (opcional). A equipe Pá Pum vai verificar.' : 'Quer deixar um comentário? (opcional)'}
            className="mt-3 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 resize-none"
          />
          <button onClick={send} disabled={sending}
            className="mt-3 w-full h-11 rounded-xl bg-[#d90b12] text-white text-sm font-bold hover:bg-[#b8070d] disabled:opacity-60 transition-colors">
            {sending ? 'Enviando...' : 'Enviar avaliação'}
          </button>
        </>
      )}
    </div>
  );
}
