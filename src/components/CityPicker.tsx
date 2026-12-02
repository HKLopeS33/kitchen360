import { useEffect, useState } from 'react';
import { MapPin, ChevronDown, X, Check, Store } from 'lucide-react';
import { toast } from 'sonner';
import { useCity, useAvailableCities, sameCity, cityLabel, type City } from '../helpers/useCity';

/** Botão "📍 Cidade" do cabeçalho + janela para escolher a cidade. */
export function CityPicker({ tone = 'light' }: { tone?: 'light' | 'dark' }) {
  const { city, setCity } = useCity();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button onClick={() => setOpen(true)} aria-label={`Cidade: ${cityLabel(city)}. Trocar cidade`}
        className={`inline-flex items-center gap-1 h-9 px-2 -mx-1 rounded-full text-[13px] font-semibold max-w-[150px] ${
          tone === 'light' ? 'text-white hover:bg-white/10' : 'text-[#1a1a1a] hover:bg-[#fff7dc]'
        }`}>
        <MapPin size={15} className={tone === 'light' ? 'text-[#ffd000] shrink-0' : 'text-[#d90b12] shrink-0'} />
        <span className="truncate">{cityLabel(city)}</span>
        <ChevronDown size={14} className="shrink-0 opacity-80" />
      </button>
      {open && <CityDialog current={city} onPick={async c => {
        if (!sameCity(c, city)) {
          try { await setCity(c); toast.success(`Mostrando lojas de ${cityLabel(c)}.`); }
          catch (err: any) { toast.error(err.message); }
        }
        setOpen(false);
      }} onClose={() => setOpen(false)} />}
    </>
  );
}

function CityDialog({ current, onPick, onClose }: { current: City; onPick: (c: City) => void; onClose: () => void }) {
  const { cities, loaded } = useAvailableCities();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label="Escolher cidade">
      <button aria-label="Fechar" onClick={onClose} className="absolute inset-0 bg-black/40 animate-fade-in cursor-default" />
      <div className="relative w-full sm:max-w-sm bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] animate-slide-up">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-lg font-black text-[#1a1a1a]">Qual é a sua cidade?</h2>
          <button onClick={onClose} aria-label="Fechar" className="w-9 h-9 rounded-full bg-[#fff7dc] text-[#4a4a4a] flex items-center justify-center"><X size={17} /></button>
        </div>
        <p className="text-xs text-[#6b6b6b] mb-4">Você vê e pede apenas das lojas da cidade escolhida.</p>

        <ul className="flex flex-col gap-2 max-h-[50vh] overflow-y-auto">
          {!loaded && [1, 2].map(i => <li key={i} className="skeleton h-14 rounded-2xl" />)}
          {loaded && cities.map(c => {
            const on = sameCity(c, current);
            return (
              <li key={`${c.city}-${c.state}`}>
                <button onClick={() => onPick({ city: c.city, state: c.state })}
                  className={`w-full flex items-center gap-3 p-3 rounded-2xl border text-left transition-colors ${on ? 'border-[#d90b12] bg-[#fff3cc]' : 'border-[#eeebe4] hover:border-[#f2cf73]'}`}>
                  <span className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${on ? 'bg-[#d90b12] text-white' : 'bg-[#fff7dc] text-[#d90b12]'}`}><MapPin size={18} /></span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold text-[#1a1a1a]">{cityLabel(c)}</span>
                    {c.stores > 0 && <span className="text-xs text-[#6b6b6b] inline-flex items-center gap-1"><Store size={11} /> {c.stores} {c.stores === 1 ? 'loja' : 'lojas'}</span>}
                  </span>
                  {on && <Check size={18} className="text-[#d90b12] shrink-0" />}
                </button>
              </li>
            );
          })}
        </ul>
        <p className="text-[11px] text-[#8a8a8a] mt-4 text-center">Sua cidade ainda não aparece? O Pá Pum está chegando em novas cidades.</p>
      </div>
    </div>
  );
}
