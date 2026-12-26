import { useEffect, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { translateError } from '../lib/errorMessages';
import { ImageUpload } from './ImageUpload';

const DAYS = [['all', 'Todo dia'], ['0', 'Dom'], ['1', 'Seg'], ['2', 'Ter'], ['3', 'Qua'], ['4', 'Qui'], ['5', 'Sex'], ['6', 'Sáb']] as const;
const FULL: Record<string, string> = { '0': 'domingo', '1': 'segunda', '2': 'terça', '3': 'quarta', '4': 'quinta', '5': 'sexta', '6': 'sábado' };
const today = () => String(new Date(Date.now() - 3 * 3600 * 1000).getUTCDay()); // horário de Recife

/** Foto que vale hoje: a do dia da semana ou a de "Todo dia" (null = nenhuma). */
export async function todayMenuPhoto(restaurantId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('chatbot_menu_photos', { p_restaurant: restaurantId });
  if (error) throw error;
  const p = (data ?? {}) as Record<string, string>;
  return p[today()] ?? p.all ?? null;
}

/** Foto do cardápio, por dia da semana, que o robô manda quando o cliente pede. */
export function MenuPhotos({ restaurantId }: { restaurantId: string }) {
  const [photos, setPhotos] = useState<Record<string, string> | null>(null);
  const [off, setOff] = useState(false); // o SQL ainda não rodou
  const [day, setDay] = useState(today);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    supabase.rpc('chatbot_menu_photos', { p_restaurant: restaurantId }).then(({ data, error }) => {
      if (!alive) return;
      setOff(!!error); setPhotos(error ? null : (data ?? {}) as Record<string, string>);
    });
    return () => { alive = false; };
  }, [restaurantId]);

  async function save(url: string) {
    setBusy(true);
    const { data, error } = await supabase.rpc('chatbot_set_menu_photo', { p_restaurant: restaurantId, p_day: day, p_url: url });
    setBusy(false);
    if (error) { toast.error(translateError(error, 'Não foi possível salvar a foto.')); return; }
    setPhotos((data ?? {}) as Record<string, string>);
    toast.success(url ? 'Foto salva. O robô já pode mandar.' : 'Foto removida.');
  }

  if (off) return null;
  const now = today();
  const note = day === 'all' ? 'Vai nos dias que não têm foto própria.'
    : photos?.[day] ? `O robô manda esta foto ${day === now ? 'hoje' : `toda ${FULL[day]}`.replace(/^toda (domingo|sábado)$/, 'todo $1')}.`
    : photos?.all ? 'Sem foto própria: o robô manda a de "Todo dia".' : 'Sem foto: o robô manda o cardápio escrito.';

  return (
    <div>
      <p className="text-sm font-semibold text-[#1a1a1a]">Foto do cardápio</p>
      <p className="text-xs text-[#666] mb-2">O robô manda a foto do dia quando o cliente pede o cardápio.</p>
      {!photos ? <Loader2 size={18} className="animate-spin text-[#d90b12]" /> : (
        <div className={busy ? 'opacity-60 pointer-events-none' : ''}>
          <div className="grid grid-cols-4 gap-1.5 mb-2" role="group" aria-label="Dia da foto">
            {DAYS.map(([k, label]) => (
              <button key={k} type="button" aria-pressed={day === k} aria-label={`${label}${photos[k] ? ', com foto' : ', sem foto'}`} onClick={() => setDay(k)}
                className={`h-10 rounded-xl text-xs font-bold flex items-center justify-center gap-1 border ${day === k ? 'bg-[#d90b12] border-[#d90b12] text-white' : 'bg-white border-gray-200 text-[#333]'}`}>
                {label}{photos[k] && <Check size={13} className={day === k ? '' : 'text-[#1b7a3a]'} />}
              </button>
            ))}
          </div>
          <ImageUpload key={day} jpeg label={null} folder="cardapio-do-dia" currentUrl={photos[day] ?? null} onUpload={url => void save(url)} onRemove={() => void save('')} />
          <p className="text-xs text-[#666] mt-1.5">{note}</p>
        </div>
      )}
    </div>
  );
}
