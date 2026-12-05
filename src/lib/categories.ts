import { UtensilsCrossed, ShoppingCart, Store, Pill, Pizza, Sandwich, CupSoda, Beer } from 'lucide-react';
import type { ComponentType } from 'react';

export type Category = 'restaurante' | 'mercado' | 'conveniencia' | 'farmacia' | 'pizzaria' | 'hamburgueria' | 'lanchonete' | 'distribuidora';

export const CATEGORIES: { id: Category; label: string; labelPlural: string; icon: ComponentType<{ size?: number; className?: string }> }[] = [
  { id: 'restaurante',   label: 'Restaurante',   labelPlural: 'Restaurantes',   icon: UtensilsCrossed },
  { id: 'pizzaria',      label: 'Pizzaria',      labelPlural: 'Pizzarias',      icon: Pizza },
  { id: 'hamburgueria',  label: 'Hamburgueria',  labelPlural: 'Hamburguerias', icon: Sandwich },
  { id: 'lanchonete',    label: 'Lanchonete',    labelPlural: 'Lanchonetes',    icon: CupSoda },
  { id: 'mercado',       label: 'Mercado',       labelPlural: 'Mercados',       icon: ShoppingCart },
  { id: 'conveniencia',  label: 'Conveniência',  labelPlural: 'Conveniência',   icon: Store },
  { id: 'distribuidora', label: 'Distribuidora', labelPlural: 'Distribuidoras', icon: Beer },
  { id: 'farmacia',      label: 'Farmácia',      labelPlural: 'Farmácias',      icon: Pill },
];

export function getCategory(id: string) {
  return CATEGORIES.find(c => c.id === id) ?? CATEGORIES[0];
}

/** Lojas de comida mostram "Cardápio"; as outras (mercado, farmácia, pet shop…) mostram "Produtos". */
const FOOD: string[] = ['restaurante', 'pizzaria', 'hamburgueria', 'lanchonete'];
export function catalogWords(category?: string | null) {
  const food = !category || FOOD.includes(category);
  return food
    ? { Title: 'Cardápio', the: 'o cardápio', in: 'no cardápio', item: 'item', Item: 'Item do cardápio' }
    : { Title: 'Produtos', the: 'os produtos', in: 'nos produtos', item: 'produto', Item: 'Produto' };
}
