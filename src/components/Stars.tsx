import { Star } from 'lucide-react';

/** Estrelas (só mostrar). */
export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value.toFixed(1)} de 5 estrelas`}>
      {[1, 2, 3, 4, 5].map(i => (
        <Star key={i} size={size}
          className={i <= Math.round(value) ? 'fill-[#ffb800] text-[#ffb800]' : 'fill-gray-200 text-gray-200'} />
      ))}
    </span>
  );
}

/** Estrelas para escolher a nota. */
export function StarInput({ value, onChange, size = 36 }: { value: number; onChange: (v: number) => void; size?: number }) {
  const labels = ['', 'Muito ruim', 'Ruim', 'Regular', 'Bom', 'Excelente'];
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Sua nota">
        {[1, 2, 3, 4, 5].map(i => (
          <button key={i} type="button" role="radio" aria-checked={value === i} aria-label={`${i} ${i === 1 ? 'estrela' : 'estrelas'}`}
            onClick={() => onChange(i)} className="p-0.5 active:scale-90 transition-transform">
            <Star size={size} className={i <= value ? 'fill-[#ffb800] text-[#ffb800]' : 'fill-gray-100 text-gray-300'} />
          </button>
        ))}
      </div>
      <span className="h-5 text-sm font-semibold text-[#5e5e5e]">{labels[value]}</span>
    </div>
  );
}

/** "★ 4,6 (12)" compacto. */
export function RatingBadge({ avg, count, className = '' }: { avg?: number | null; count?: number; className?: string }) {
  if (!count || avg == null) return null;
  return (
    <span className={`inline-flex items-center gap-1 text-[12px] font-bold text-[#1a1a1a] ${className}`}>
      <Star size={12} className="fill-[#ffb800] text-[#ffb800]" />
      {Number(avg).toFixed(1).replace('.', ',')}
      <span className="font-normal text-[#888]">({count})</span>
    </span>
  );
}
