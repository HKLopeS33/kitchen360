import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShoppingBag, Plus, Minus, X, ChevronRight, Trash2 } from 'lucide-react';
import { useCart, lineSummary } from '../helpers/useCart';
import { useShippingRule } from '../helpers/freeShipping';
import { FreeShippingBar } from './FreeShippingBar';

function formatPrice(p: number) { return `R$ ${Number(p).toFixed(2).replace('.', ',')}`; }

/**
 * Botão compacto de carrinho (canto inferior esquerdo) que mostra itens e total.
 * Ao tocar, abre uma gaveta com os itens, ajuste de quantidade e "Finalizar pedido".
 */
export function FloatingCart({ variant = 'pill' }: { variant?: 'pill' | 'bar' } = {}) {
  const { items, updateQty, clearCart, totalItems, totalPrice, restaurantId } = useCart();
  const shippingRule = useShippingRule(restaurantId);
  const [open, setOpen] = useState(false);

  // Fecha com Esc e trava o scroll da página enquanto a gaveta está aberta.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open]);

  if (totalItems === 0) return null;
  const sheetOpen = open && totalItems > 0;

  return (
    <>
      {/* Barra larga (página da loja): quantidade, total e "Ver sacola" */}
      {!sheetOpen && variant === 'bar' && (
        <div className="fixed z-40 inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] px-3 animate-fade-in-up">
          <button
            onClick={() => setOpen(true)}
            aria-label={`Ver sacola: ${totalItems} ${totalItems === 1 ? 'item' : 'itens'}, ${formatPrice(totalPrice)}`}
            className="mx-auto max-w-2xl w-full h-[60px] rounded-[18px] bg-[#1a1a1a] text-white flex items-center gap-3 pl-4 pr-2 shadow-[0_10px_24px_rgba(0,0,0,0.25)] active:scale-[0.99] transition-transform"
          >
            <span className="min-w-[28px] h-7 px-1.5 rounded-full bg-[#ffd000] text-[#1a1a1a] text-[13px] font-black flex items-center justify-center tabular-nums">{totalItems}</span>
            <span className="flex-1 text-left text-[15px] font-black tabular-nums">{formatPrice(totalPrice)}</span>
            <span className="h-11 px-4 rounded-[13px] bg-[#d90b12] text-[14px] font-black flex items-center gap-1">
              <ShoppingBag size={16} /> Ver sacola
            </span>
          </button>
        </div>
      )}

      {/* Botão compacto */}
      {!sheetOpen && variant === 'pill' && (
        <button
          onClick={() => setOpen(true)}
          aria-label={`Abrir carrinho: ${totalItems} ${totalItems === 1 ? 'item' : 'itens'}, ${formatPrice(totalPrice)}`}
          className="fixed z-40 left-4 sm:left-[max(1rem,calc(50%-23rem))] bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] flex items-center gap-2 h-12 pl-1.5 pr-4 rounded-full bg-[#d90b12] text-white shadow-[0_8px_20px_rgba(217,11,18,0.35)] hover:bg-[#b8070d] active:scale-95 transition-transform animate-fade-in-up"
        >
          <span className="relative w-9 h-9 rounded-full bg-white/15 flex items-center justify-center">
            <ShoppingBag size={18} />
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#ffd000] text-[#1a1a1a] text-[10px] font-black flex items-center justify-center ring-2 ring-[#d90b12]">
              {totalItems}
            </span>
          </span>
          <span className="text-[14px] font-black tabular-nums">{formatPrice(totalPrice)}</span>
        </button>
      )}

      {/* Gaveta */}
      {sheetOpen && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Seu carrinho">
          <button aria-label="Fechar carrinho" onClick={() => setOpen(false)} className="absolute inset-0 bg-black/40 animate-fade-in cursor-default" />

          <div className="absolute inset-x-0 bottom-0 mx-auto max-w-2xl bg-white rounded-t-3xl shadow-[0_-8px_32px_rgba(0,0,0,0.18)] flex flex-col max-h-[80vh] animate-fade-in-up pb-[env(safe-area-inset-bottom,0px)]">
            <div className="pt-2.5 flex justify-center"><span className="w-10 h-1 rounded-full bg-[#ebe6dc]" /></div>

            <div className="flex items-center justify-between px-5 pt-2 pb-3">
              <div>
                <h2 className="text-lg font-black text-[#1a1a1a]">Seu carrinho</h2>
                <p className="text-xs text-[#8a8a8a]">{totalItems} {totalItems === 1 ? 'item' : 'itens'}</p>
              </div>
              <div className="flex items-center gap-1">
                <button onClick={() => { clearCart(); setOpen(false); }} className="h-9 px-3 rounded-full text-xs font-semibold text-[#b4453a] hover:bg-red-50 flex items-center gap-1">
                  <Trash2 size={14} /> Limpar
                </button>
                <button onClick={() => setOpen(false)} aria-label="Fechar" className="w-9 h-9 rounded-full bg-[#fff7dc] text-[#4a4a4a] flex items-center justify-center">
                  <X size={17} />
                </button>
              </div>
            </div>

            <ul className="flex-1 overflow-y-auto px-5 divide-y divide-[#eeebe4] border-y border-[#eeebe4]">
              {items.map(line => {
                const { item, quantity } = line;
                const summary = lineSummary(line);
                return (
                <li key={line.key} className="flex items-center gap-3 py-3">
                  {item.image_url ? (
                    <img src={item.image_url} alt="" className="w-12 h-12 rounded-xl object-cover shrink-0" />
                  ) : (
                    <div className="w-12 h-12 rounded-xl bg-[#fff7dc] shrink-0" />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-[#1a1a1a] truncate">{item.name}</p>
                    {summary && <p className="text-[11px] text-[#7a7a7a] line-clamp-2">{summary}</p>}
                    <p className="text-xs text-[#8a8a8a] tabular-nums">{formatPrice(line.unitPrice * quantity)}</p>
                  </div>
                  <div className="flex items-center gap-1 bg-[#fff7dc] rounded-full p-1 shrink-0">
                    <button onClick={() => updateQty(line.key, quantity - 1)} aria-label={`Diminuir ${item.name}`}
                      className="w-7 h-7 rounded-full bg-white text-[#d90b12] flex items-center justify-center shadow-sm">
                      {quantity === 1 ? <Trash2 size={13} /> : <Minus size={14} />}
                    </button>
                    <span className="w-6 text-center text-sm font-bold tabular-nums">{quantity}</span>
                    <button onClick={() => updateQty(line.key, quantity + 1)} aria-label={`Aumentar ${item.name}`}
                      className="w-7 h-7 rounded-full bg-[#d90b12] text-white flex items-center justify-center">
                      <Plus size={14} />
                    </button>
                  </div>
                </li>
                );
              })}
            </ul>

            <div className="px-5 pt-4 pb-4 space-y-3">
              <FreeShippingBar rule={shippingRule} total={totalPrice} />
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-[#6b6b6b]">Subtotal</span>
                <span className="text-xl font-black text-[#5c0306] tabular-nums">{formatPrice(totalPrice)}</span>
              </div>
              <Link to="/cart" onClick={() => setOpen(false)}
                className="flex items-center justify-center gap-1.5 h-12 rounded-2xl bg-[#d90b12] text-white font-bold hover:bg-[#b8070d]">
                Finalizar pedido <ChevronRight size={18} />
              </Link>
              <button onClick={() => setOpen(false)} className="w-full h-10 text-sm font-semibold text-[#d90b12]">
                Continuar escolhendo
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
