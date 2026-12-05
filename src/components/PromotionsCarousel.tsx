import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { Tag, ChevronRight, Zap, Ticket } from 'lucide-react';
import { useCouponDeals } from '../helpers/useCoupons';
import { useActivePromotions } from '../helpers/usePromotions';
import { useCity, sameCity } from '../helpers/useCity';

export function PromotionsCarousel() {
  const { promotions: all, isLoading } = useActivePromotions();
  const { city } = useCity();
  // Só promoções de lojas da cidade escolhida.
  const promotions = all.filter(p => sameCity({ city: p.restaurant_city, state: p.restaurant_state }, city));
  const { deals: allDeals, loading: dealsLoading } = useCouponDeals();
  const deals = allDeals.filter(d => sameCity({ city: d.restaurant_city, state: d.restaurant_state }, city));
  const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;
  const total = promotions.length + deals.length;
  const scrollRef = useRef<HTMLDivElement>(null);

  if (isLoading && dealsLoading) {
    return (
      <div>
        <div className="h-5 w-36 bg-gray-200 rounded-lg mb-3 animate-pulse" />
        <div className="flex gap-3 overflow-hidden">
          {[1, 2].map(i => <div key={i} className="w-52 h-28 rounded-2xl bg-gray-200 animate-pulse shrink-0" />)}
        </div>
      </div>
    );
  }

  if (total === 0) return null;

  return (
    <div className="animate-fade-in-up">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-xl font-black tracking-tight text-[#1a1a1a] flex items-center gap-1.5">
          <Tag size={18} className="text-[#e8590c]" /> Promoções
        </h2>
        <span className="text-xs text-[#5e5e5e]">{total} oferta{total !== 1 ? 's' : ''}</span>
      </div>

      <div ref={scrollRef} className="flex gap-3 overflow-x-auto pb-2 snap-x snap-mandatory scrollbar-none -mx-4 px-4 scroll-px-4 sm:mx-0 sm:px-0">
        {deals.map(d => (
          <Link
            key={d.id}
            to={`/restaurantes/${d.restaurant_id}`}
            className="shrink-0 snap-start w-[290px] h-[136px] rounded-[22px] p-4 flex flex-col justify-between relative overflow-hidden bg-gradient-to-br from-[#d90b12] to-[#8f050a] text-white"
          >
            {d.image_url
              ? <img src={d.image_url} alt="" loading="lazy" className="absolute right-0 top-0 h-full w-[44%] object-cover opacity-90 [mask-image:linear-gradient(to_left,black_55%,transparent)]" />
              : <Ticket aria-hidden size={110} strokeWidth={1.1} className="absolute -right-4 -bottom-5 text-[#ffd000]/80" />}
            <span className="relative self-start text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wide bg-[#ffd000] text-[#1a1a1a]">
              Cupom -{String(d.percent).replace('.', ',')}%
            </span>
            <div className="relative max-w-[64%]">
              <p className="text-[19px] font-black leading-[1.05] line-clamp-2">{d.item_name}</p>
              <div className="flex items-baseline gap-1.5 mt-1">
                <span className="text-base font-black text-[#ffd000]">{brl(d.promo_price)}</span>
                <span className="text-[11px] line-through text-white/60">{brl(d.price)}</span>
              </div>
            </div>
            <p className="relative flex items-center gap-0.5 text-[11px] font-semibold text-white/80">
              <span className="truncate max-w-[150px]">{d.restaurant_name}</span>
              <span className="text-white/60">· restam {d.remaining}</span> <ChevronRight size={13} />
            </p>
          </Link>
        ))}
        {promotions.map((p, idx) => {
          const dark = idx % 2 === 0;
          const label = p.type === 'combo' ? 'Combo' : p.type === 'desconto' ? 'Desconto' : 'Promoção';
          return (
            <Link
              key={p.id}
              to={`/restaurantes/${p.restaurant_id}`}
              className={`shrink-0 snap-start w-[290px] h-[136px] rounded-[22px] p-4 flex flex-col justify-between relative overflow-hidden ${
                dark ? 'bg-gradient-to-br from-[#1a1a1a] to-[#3a0a0a] text-white' : 'bg-[#ffd000] text-[#1a1a1a]'
              }`}
            >
              {p.image_url && (
                <img src={p.image_url} alt="" loading="lazy" className="absolute right-0 top-0 h-full w-[44%] object-cover opacity-90 [mask-image:linear-gradient(to_left,black_55%,transparent)]" />
              )}
              {!p.image_url && (
                <Zap aria-hidden size={110} strokeWidth={1.1} className={`absolute -right-4 -bottom-5 ${dark ? 'text-[#ffd000]' : 'text-[#d90b12]/70'}`} />
              )}

              <span className={`relative self-start text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wide ${dark ? 'bg-[#ffd000] text-[#1a1a1a]' : 'bg-[#1a1a1a] text-white'}`}>
                {p.badge || label}
              </span>

              <div className="relative max-w-[64%]">
                <p className="text-[19px] font-black leading-[1.05] line-clamp-2">{p.title}</p>
                {p.promo_price ? (
                  <div className="flex items-baseline gap-1.5 mt-1">
                    <span className={`text-base font-black ${dark ? 'text-[#ffd000]' : 'text-[#d90b12]'}`}>
                      R$ {Number(p.promo_price).toFixed(2).replace('.', ',')}
                    </span>
                    {p.original_price && (
                      <span className={`text-[11px] line-through ${dark ? 'text-white/55' : 'text-[#1a1a1a]/55'}`}>
                        R$ {Number(p.original_price).toFixed(2).replace('.', ',')}
                      </span>
                    )}
                  </div>
                ) : (
                  <p className={`text-[12px] mt-1 truncate ${dark ? 'text-white/75' : 'text-[#1a1a1a]/70'}`}>{p.restaurant_name}</p>
                )}
              </div>

              <p className={`relative flex items-center gap-0.5 text-[11px] font-semibold ${dark ? 'text-white/70' : 'text-[#1a1a1a]/70'}`}>
                <span className="truncate max-w-[150px]">{p.restaurant_name}</span> <ChevronRight size={13} />
              </p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
