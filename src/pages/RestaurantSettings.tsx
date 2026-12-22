import { StoreSidebar } from '../components/StoreSidebar';
import { catalogWords } from '../lib/categories';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, ChevronRight, Store, User, CreditCard, LifeBuoy, ExternalLink as OpenIcon,
  BarChart3, Lightbulb, Tag,
} from 'lucide-react';
import { useAuth } from '../helpers/useAuth';
import { AppLoading } from '../components/AppLoading';
import { useMyRestaurant } from '../helpers/useRestaurants';
import { NotificationBell } from '../components/NotificationBell';
import { OwnerMenu } from '../components/OwnerMenu';
import { AlertSettings } from '../components/OrderAlerts';
import { PhoneAppCard } from '../components/PhoneAppCard';
import { MercadoPagoConnect } from '../components/MercadoPagoConnect';
import { CashSettingsCard } from '../components/Cash';
import { ChatbotCard } from '../components/ChatbotCard';
import { desktop } from '../helpers/desktop';
import { DesktopPrinterCard } from '../components/DesktopPrinting';
import { loadAlertPrefs, saveAlertPrefs, type AlertPrefs } from '../helpers/orderAlerts';


function Section({ title, icon, children, right }: { title: string; icon: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="bg-white rounded-2xl shadow-sm p-5 animate-fade-in-up">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 className="font-bold text-[#1a1a1a] flex items-center gap-2">{icon} {title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

function RowLink({ to, icon, title, desc }: { to: string; icon: ReactNode; title: string; desc: string }) {
  return (
    <Link to={to} className="flex items-center gap-3 px-1 py-3 border-b border-gray-50 last:border-0 hover:bg-[#f7f5f0] rounded-xl transition-colors">
      <span className="w-9 h-9 rounded-full bg-[#fff7dc] text-[#d90b12] flex items-center justify-center shrink-0">{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold text-[#1a1a1a]">{title}</span>
        <span className="block text-xs text-[#888] truncate">{desc}</span>
      </span>
      <ChevronRight size={16} className="text-[#bbb] shrink-0" />
    </Link>
  );
}

/** Configurações do app para o estabelecimento. */
export function RestaurantSettings() {
  const { user, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { restaurant, isLoading, refetch } = useMyRestaurant(user?.id ?? null);

  const [prefs, setPrefsState] = useState<AlertPrefs>(loadAlertPrefs);
  const setPrefs = (p: AlertPrefs) => { setPrefsState(p); saveAlertPrefs(p); };

  useEffect(() => {
    if (authLoading) return;
    if (!user) navigate('/login');
    else if (user.role === 'client') navigate('/restaurantes');
  }, [user, authLoading, navigate]);

  useEffect(() => { window.scrollTo(0, 0); }, []);

  // Vindo da notificação "Conecte o Mercado Pago": rola até o cartão e destaca.
  const [highlightMp, setHighlightMp] = useState(false);
  useEffect(() => {
    if (!restaurant || window.location.hash !== '#mercado-pago') return;
    const t = setTimeout(() => {
      document.getElementById('mercado-pago')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setHighlightMp(true);
      setTimeout(() => setHighlightMp(false), 4000);
    }, 300);
    return () => clearTimeout(t);
  }, [restaurant]);

  // Ao voltar para o app (ex.: depois de conectar o Mercado Pago no navegador),
  // atualiza a situação da loja.
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') refetch(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => { document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible); };
  }, [refetch]);
  if (authLoading || !user) return <AppLoading />;

  return (
    <div className="xl:pl-[88px] 2xl:pl-[348px] min-h-screen bg-[#f7f5f0]">
      <StoreSidebar />
      <header className="bg-white border-b border-gray-100 sticky top-0 z-40">
        <div className="max-w-2xl lg:max-w-3xl mx-auto safe-px h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Link to="/meu-restaurante" aria-label="Voltar ao painel" className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-[#4a4a4a] hover:bg-[#fff7dc]">
              <ArrowLeft size={20} />
            </Link>
            <span className="font-bold text-[#1a1a1a] truncate">Configurações</span>
          </div>
          <div className="flex items-center gap-2">
            <NotificationBell userId={user.id} />
            <OwnerMenu />
          </div>
        </div>
      </header>

      <main className="max-w-2xl lg:max-w-3xl mx-auto safe-px py-6 flex flex-col gap-5">
        {isLoading ? (
          <div className="space-y-3">{[1, 2, 3].map(i => <div key={i} className="skeleton h-32" />)}</div>
        ) : !restaurant ? (
          <div className="bg-white rounded-2xl shadow-sm p-6 text-center text-sm text-[#555]">
            Cadastre seu estabelecimento primeiro.
            <Link to="/meu-restaurante" className="block mt-3 font-semibold text-[#d90b12] hover:underline">Ir para o painel</Link>
          </div>
        ) : (
          <>
            {/* ── Vendas ── */}
            <Section title="Vendas" icon={<BarChart3 size={18} className="text-[#e8590c]" />}>
              <div className="flex flex-col">
                <RowLink to="/configuracoes/relatorios" icon={<BarChart3 size={16} />} title="Relatórios de vendas" desc="Faturamento, pedidos, mais vendidos, horários e clientes" />
                <RowLink to="/configuracoes/relatorios#dicas" icon={<Lightbulb size={16} />} title="Dicas para vender mais" desc="O que melhorar na sua loja, com base nos seus dados" />
                <RowLink to="/meu-restaurante?aba=promocoes" icon={<Tag size={16} />} title="Promoções e combos" desc="Ofertas que aparecem no destaque do app" />
              </div>
            </Section>

            {/* ── Pagamentos ── */}
            <div id="mercado-pago" className={`scroll-mt-20 rounded-2xl transition-shadow duration-500 ${highlightMp ? 'ring-4 ring-[#ffd000] ring-offset-2 ring-offset-[#f7f5f0]' : ''}`}>
              <MercadoPagoConnect restaurant={restaurant} onChanged={refetch} />
            </div>

            <CashSettingsCard restaurant={restaurant} onChanged={refetch} />

            <DesktopPrinterCard storeName={restaurant.name} />

            <ChatbotCard restaurantId={restaurant.id} email={user.email} />

            {/* ── Alertas ── */}
            {!desktop() && <PhoneAppCard userId={user.id} audience="restaurant" />}

            <AlertSettings prefs={prefs} setPrefs={setPrefs} />

            {/* ── Loja e conta ── */}
            <Section title="Loja e conta" icon={<Store size={18} className="text-[#e8590c]" />}>
              <div className="flex flex-col">
                <RowLink to="/configuracoes/estabelecimento" icon={<Store size={16} />} title="Dados do estabelecimento" desc="Nome, categoria, horário, endereço, foto e entrega" />
                <RowLink to={`/restaurantes/${restaurant.id}`} icon={<OpenIcon size={16} />} title="Ver minha loja" desc={catalogWords(restaurant.category).Title === 'Cardápio' ? 'Como os clientes veem seu cardápio' : 'Como os clientes veem seus produtos'} />
                <RowLink to="/meus-dados" icon={<User size={16} />} title="Meu perfil" desc="Seu nome, telefone e senha" />
                <RowLink to="/assinatura" icon={<CreditCard size={16} />} title="Assinatura" desc="Mensalidade e situação do acesso" />
                <RowLink to="/suporte" icon={<LifeBuoy size={16} />} title="Ajuda e suporte" desc="Fale com a equipe PaPum" />
              </div>
            </Section>
          </>
        )}
      </main>
    </div>
  );
}
