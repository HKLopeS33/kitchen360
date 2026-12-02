import { Link } from 'react-router-dom';
import { Home, Package, ShoppingBag, User } from 'lucide-react';
import { useAuth } from '../helpers/useAuth';
import { useCart } from '../helpers/useCart';

type Tab = 'inicio' | 'pedidos' | 'carrinho' | 'perfil';

/** Barra de navegação fixa embaixo (cliente/visitante), estilo app. */
export function BottomNav({ active }: { active: Tab }) {
  const { user } = useAuth();
  const { totalItems } = useCart();
  const logged = !!user;

  const items: { key: Tab; label: string; to: string; icon: typeof Home; badge?: number }[] = [
    { key: 'inicio', label: 'Início', to: '/restaurantes', icon: Home },
    { key: 'pedidos', label: 'Pedidos', to: logged ? '/meus-pedidos' : '/login', icon: Package },
    { key: 'carrinho', label: 'Carrinho', to: '/cart', icon: ShoppingBag, badge: totalItems },
    { key: 'perfil', label: logged ? 'Perfil' : 'Entrar', to: logged ? '/meus-dados' : '/login', icon: User },
  ];

  return (
    <nav aria-label="Navegação principal"
      className="fixed inset-x-0 bottom-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#eeebe4] pb-[env(safe-area-inset-bottom,0px)]">
      <div className="max-w-2xl mx-auto h-16 grid grid-cols-4">
        {items.map(it => {
          const Icon = it.icon;
          const on = it.key === active;
          return (
            <Link key={it.key} to={it.to} aria-current={on ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] ${on ? 'font-bold text-[#d90b12]' : 'font-semibold text-[#7a7a7a] hover:text-[#3d3d3d]'}`}>
              <span className="relative">
                <Icon size={22} strokeWidth={on ? 2.4 : 2} />
                {!!it.badge && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#d90b12] text-white text-[10px] font-black flex items-center justify-center ring-2 ring-white">
                    {it.badge}
                  </span>
                )}
              </span>
              {it.label}
              {on && <span className="absolute top-0 w-8 h-[3px] rounded-b-full bg-[#d90b12]" />}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
