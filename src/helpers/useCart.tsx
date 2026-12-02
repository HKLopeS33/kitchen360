import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import type { MenuItem } from '../lib/supabase';

/** Complemento escolhido (ex.: "Bacon" no grupo "Adicionais"). */
export interface ChosenOption {
  id: string;
  group: string;
  name: string;
  price: number;
}

/**
 * Uma linha do carrinho. O mesmo lanche com complementos diferentes vira
 * linhas diferentes (key = item + complementos + observação).
 */
export interface CartItem {
  key: string;
  item: MenuItem;
  quantity: number;
  options: ChosenOption[];
  note: string;
  /** Preço de 1 unidade já com os complementos. */
  unitPrice: number;
}

interface CartContextType {
  items: CartItem[];
  restaurantId: string | null;
  /** Adiciona 1 (ou qty) unidade; sem complementos, soma na linha do item. */
  addItem: (item: MenuItem, extra?: { options?: ChosenOption[]; note?: string; quantity?: number }) => void;
  removeItem: (key: string) => void;
  updateQty: (key: string, qty: number) => void;
  clearCart: () => void;
  totalItems: number;
  totalPrice: number;
}

const CartContext = createContext<CartContextType | null>(null);
const CART_KEY = 'cf_cart_v2';

export function lineKey(itemId: string, options: ChosenOption[] = [], note = '') {
  const ids = options.map(o => o.id).sort().join(',');
  return [itemId, ids, note.trim().toLowerCase()].filter((v, i) => i === 0 || v).join('|');
}

/** Carrinho salvo antes dos complementos: completa os campos novos. */
function migrate(raw: unknown): CartItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((l: any) => l?.item?.id).map((l: any) => {
    const options: ChosenOption[] = Array.isArray(l.options) ? l.options : [];
    const note = typeof l.note === 'string' ? l.note : '';
    const unitPrice = Number(l.unitPrice ?? (Number(l.item.price) + options.reduce((t, o) => t + Number(o.price || 0), 0)));
    return { key: l.key ?? lineKey(l.item.id, options, note), item: l.item, quantity: Number(l.quantity) || 1, options, note, unitPrice };
  });
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem(CART_KEY);
      return raw ? migrate(JSON.parse(raw)) : [];
    } catch { return []; }
  });

  const restaurantId = items.length > 0 ? items[0].item.restaurant_id : null;

  useEffect(() => {
    try { localStorage.setItem(CART_KEY, JSON.stringify(items)); } catch { /* ignore */ }
  }, [items]);

  const addItem: CartContextType['addItem'] = (item, extra = {}) => {
    const options = extra.options ?? [];
    const note = (extra.note ?? '').trim().slice(0, 200);
    const qty = Math.max(1, extra.quantity ?? 1);
    const key = lineKey(item.id, options, note);
    const unitPrice = Number(item.price) + options.reduce((t, o) => t + Number(o.price || 0), 0);
    setItems(prev => {
      // Se for de outro restaurante, limpa o carrinho
      if (prev.length > 0 && prev[0].item.restaurant_id !== item.restaurant_id) {
        return [{ key, item, quantity: qty, options, note, unitPrice }];
      }
      const existing = prev.find(i => i.key === key);
      if (existing) return prev.map(i => i.key === key ? { ...i, quantity: Math.min(99, i.quantity + qty) } : i);
      return [...prev, { key, item, quantity: qty, options, note, unitPrice }];
    });
  };

  const removeItem = (key: string) => setItems(prev => prev.filter(i => i.key !== key));

  const updateQty = (key: string, qty: number) => {
    if (qty <= 0) return removeItem(key);
    setItems(prev => prev.map(i => i.key === key ? { ...i, quantity: Math.min(99, qty) } : i));
  };

  const clearCart = () => setItems([]);

  const totalItems = items.reduce((s, i) => s + i.quantity, 0);
  const totalPrice = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);

  return (
    <CartContext.Provider value={{ items, restaurantId, addItem, removeItem, updateQty, clearCart, totalItems, totalPrice }}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
}

/** "Bacon, Cheddar · sem cebola" — resumo para mostrar abaixo do nome. */
export function lineSummary(l: { options?: ChosenOption[]; note?: string }) {
  const parts = (l.options ?? []).map(o => o.name);
  const s = parts.join(', ');
  return [s, l.note ? `Obs.: ${l.note}` : ''].filter(Boolean).join(' · ');
}
