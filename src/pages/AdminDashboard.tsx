import { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { LogOut, CheckCircle2, Banknote, Ban, RotateCcw, Pencil, Check, X, Clock, Store, CreditCard, Eye, EyeOff, Zap, LayoutDashboard, Star, Settings, Ticket, Inbox, Wallet, Bike, Filter } from 'lucide-react';
import { AdminFunnel } from '../components/admin/AdminFunnel';
import { AdminRevenue } from '../components/admin/AdminRevenue';
import { AdminRequests } from '../components/StoreRequests';
import { ChatbotAdmin } from '../components/admin/ChatbotAdmin';
import { toast } from 'sonner';
import { useAuth } from '../helpers/useAuth';
import { AppLoading } from '../components/AppLoading';
import { AdminCashCommission, AdminCommissionCard, AdminCounterFee } from '../components/AdminCommissionCard';
import { AdminSocialToggle } from '../components/AdminSocialToggle';
import { useAdminSubscriptions, useMonthlyFee } from '../helpers/useRestaurants';
import { supabase } from '../lib/supabase';
import type { Restaurant } from '../lib/supabase';
import logo from '../assets/logo.webp';
import { NotificationBell } from '../components/NotificationBell';
import { AdminOverview } from '../components/admin/AdminOverview';
import { AdminReviews } from '../components/admin/AdminReviews';
import { AdminCoupons } from '../components/admin/AdminCoupons';
import { AdminCouriers } from '../components/admin/AdminCouriers';
import { RatingBadge } from '../components/Stars';
import { isFeatured } from '../helpers/useReviews';

type AdminTab = 'visao' | 'receita' | 'lojas' | 'avaliacoes' | 'cupons' | 'solicitacoes' | 'entregadores' | 'funil' | 'ajustes';
const TABS: { key: AdminTab; label: string; icon: typeof Store }[] = [
  { key: 'visao', label: 'Visão geral', icon: LayoutDashboard },
  { key: 'receita', label: 'Receita', icon: Wallet },
  { key: 'lojas', label: 'Lojas', icon: Store },
  { key: 'avaliacoes', label: 'Avaliações', icon: Star },
  { key: 'cupons', label: 'Cupons', icon: Ticket },
  { key: 'solicitacoes', label: 'Solicitações', icon: Inbox },
  { key: 'entregadores', label: 'Operação', icon: Bike },
  { key: 'funil', label: 'Funil e erros', icon: Filter },
  { key: 'ajustes', label: 'Ajustes', icon: Settings },
];

/** Menu lateral escuro do admin no computador (telas de 1280px ou mais). */
const GROUPS: { title: string; items: AdminTab[] }[] = [
  { title: 'Painel', items: ['visao', 'receita'] },
  { title: 'Rede', items: ['lojas', 'entregadores'] },
  { title: 'Crescimento', items: ['funil', 'cupons', 'avaliacoes'] },
  { title: 'Atendimento', items: ['solicitacoes'] },
  { title: 'Sistema', items: ['ajustes'] },
];
const DESK_LABEL: Partial<Record<AdminTab, string>> = { receita: 'Receita e comissões', solicitacoes: 'Solicitações e chatbot', funil: 'Funil de vendas e erros' };

export function AdminSidebar({ tab, onTab, name, onLogout }: { tab: AdminTab; onTab: (t: AdminTab) => void; name?: string | null; onLogout: () => void }) {
  return (
    <aside className="hidden xl:flex fixed inset-y-0 left-0 z-40 w-[260px] flex-col bg-[#141416] px-3 py-5">
      <Link to="/restaurantes" className="flex items-center gap-2.5 px-3 pb-3">
        <span className="text-[24px] font-black tracking-tight text-[#ffd000]">PaPum</span>
        <span className="text-[11px] font-black text-[#141416] bg-[#ffd000] px-2 py-0.5 rounded-full">ADMIN</span>
      </Link>
      <nav className="flex-1 overflow-y-auto">
        {GROUPS.map(g => (
          <div key={g.title}>
            <p className="mt-4 mb-1 px-3 text-[11px] font-black uppercase tracking-wider text-[#8b8b94]">{g.title}</p>
            {g.items.map(k => {
              const t = TABS.find(x => x.key === k)!;
              const I = t.icon;
              const on = tab === k;
              return (
                <button key={k} type="button" onClick={() => { onTab(k); window.scrollTo({ top: 0 }); }}
                  className={`w-full h-10 px-3 rounded-xl flex items-center gap-3 text-[14px] transition ${on ? 'bg-[#2a2a30] text-white font-extrabold' : 'text-[#d0d0d6] font-semibold hover:bg-white/5 hover:text-white'}`}>
                  <I size={17} className={on ? 'text-[#ffd000]' : 'text-[#8b8b94]'} />
                  <span className="truncate">{DESK_LABEL[k] ?? t.label}</span>
                  {on && <span className="ml-auto w-1 h-5 rounded-full bg-[#ffd000]" />}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="mt-3 p-3 rounded-2xl bg-[#2a2a30] flex items-center gap-2.5">
        <span className="w-9 h-9 rounded-full bg-[#d90b12] text-white font-black flex items-center justify-center uppercase shrink-0">{name?.trim()?.[0] ?? 'A'}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-bold text-white truncate">{name ?? 'Administrador'}</span>
          <span className="block text-[11px] text-[#bdbdc4]">Administrador</span>
        </span>
        <button type="button" onClick={onLogout} aria-label="Sair" title="Sair" className="w-9 h-9 rounded-xl text-[#bdbdc4] hover:text-white hover:bg-white/10 flex items-center justify-center shrink-0"><LogOut size={16} /></button>
      </div>
    </aside>
  );
}

type StoreFilter = 'all' | 'visible' | 'hidden' | 'mp' | 'no_mp';
const STORE_FILTERS: { key: StoreFilter; label: string; test: (r: Restaurant) => boolean }[] = [
  { key: 'all', label: 'Todos', test: () => true },
  { key: 'visible', label: 'Visíveis', test: r => !r.hidden_by_admin },
  { key: 'hidden', label: 'Ocultos', test: r => !!r.hidden_by_admin },
  { key: 'mp', label: 'Mercado Pago conectado', test: r => !!r.mp_oauth_connected },
  { key: 'no_mp', label: 'Sem Mercado Pago', test: r => !r.mp_oauth_connected },
];

function formatPrice(p: number) { return `R$ ${Number(p).toFixed(2).replace('.', ',')} /mês`; }
function formatDate(d: string | null) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
}
function daysLeft(d: string | null) {
  if (!d) return null;
  return Math.ceil((new Date(d).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

const STATUS_META: Record<Restaurant['subscription_status'], { label: string; dot: string; text: string }> = {
  trial:     { label: 'Teste',     dot: 'bg-blue-400',   text: 'text-blue-600' },
  active:    { label: 'Ativo',     dot: 'bg-[#e8590c]',  text: 'text-[#d90b12]' },
  past_due:  { label: 'Vencido',   dot: 'bg-orange-400', text: 'text-orange-600' },
  suspended: { label: 'Suspenso',  dot: 'bg-red-400',    text: 'text-red-500' },
};

export function AdminDashboard() {
  const { user, logout, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { restaurants, isLoading, registerPayment, suspend, reactivate, setHidden, setFeatured } = useAdminSubscriptions();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('aba') as AdminTab | null;
  const tab: AdminTab = TABS.some(t => t.key === tabParam) ? tabParam! : 'visao';
  const setTab = (t: AdminTab) => { setSearchParams(t === 'visao' ? {} : { aba: t }, { replace: true }); window.scrollTo(0, 0); };
  const [featuringId, setFeaturingId] = useState<string | null>(null);
  const featuring = restaurants.find(r => r.id === featuringId) ?? null;
  const { fee, updateFee } = useMonthlyFee();

  const [editingFee, setEditingFee] = useState(false);
  const [feeInput, setFeeInput] = useState('');
  const [savingFee, setSavingFee] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [listFilter, setListFilter] = useState<StoreFilter>('all');
  const [adminToken, setAdminToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [savingToken, setSavingToken] = useState(false);
  const [tokenConfigured, setTokenConfigured] = useState(false);
  const [publicKey, setPublicKey] = useState('');
  const [savingKey, setSavingKey] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) navigate('/login');
    else if (user.role !== 'admin') navigate('/restaurantes');
  }, [user, authLoading, navigate]);

  useEffect(() => { setFeeInput(String(fee)); }, [fee]);

  // O token nunca volta para o navegador: só perguntamos ao banco se ele existe.
  useEffect(() => {
    supabase.rpc('admin_mp_token_configured')
      .then(({ data }) => setTokenConfigured(data === true));
    supabase.from('app_settings').select('value').eq('key', 'admin_mp_public_key').maybeSingle()
      .then(({ data }) => setPublicKey(data?.value ?? ''));
  }, []);

  // Public Key é pública (vai para o formulário de cartão no navegador).
  async function handleSavePublicKey() {
    setSavingKey(true);
    const value = publicKey.trim();
    const { error } = value
      ? await supabase.from('app_settings').upsert({ key: 'admin_mp_public_key', value, updated_at: new Date().toISOString() })
      : await supabase.from('app_settings').delete().eq('key', 'admin_mp_public_key');
    setSavingKey(false);
    if (error) toast.error(error.message);
    else toast.success(value ? 'Public Key salva! Cartão ativado nas mensalidades.' : 'Public Key removida.');
  }

  async function handleSaveToken() {
    if (!adminToken.trim()) { toast.error('Informe o Access Token'); return; }
    setSavingToken(true);
    try {
      const { error } = await supabase.rpc('set_admin_mp_token', { p_token: adminToken.trim() });
      if (error) throw new Error(error.message);
      setAdminToken('');
      setShowToken(false);
      setTokenConfigured(true);
      toast.success('Token salvo! Pagamentos de mensalidade serão direcionados à sua conta.');
    } catch (err: any) { toast.error(err.message); }
    finally { setSavingToken(false); }
  }

  async function handleSaveFee() {
    const value = Number(feeInput.replace(',', '.'));
    if (isNaN(value) || value < 0) { toast.error('Valor inválido'); return; }
    setSavingFee(true);
    try { await updateFee(value); toast.success('Mensalidade atualizada!'); setEditingFee(false); }
    catch (err: any) { toast.error(err.message); }
    finally { setSavingFee(false); }
  }

  async function toggleHidden(restaurant: Restaurant) {
    const hide = !restaurant.hidden_by_admin;
    if (hide && !confirm(`Ocultar "${restaurant.name}" do app? A loja some da lista e das promoções e não recebe pedidos novos. Você pode mostrar de novo quando quiser.`)) return;
    setBusyId(restaurant.id);
    try {
      await setHidden(restaurant.id, hide);
      toast.success(hide ? `"${restaurant.name}" oculta do app.` : `"${restaurant.name}" visível de novo.`);
    } catch (err: any) { toast.error(err.message); }
    finally { setBusyId(null); }
  }

  // Permissão de pagamento na entrega, em dinheiro ou cartão (o banco confere que é o admin e avisa a loja).
  const [cash, setCash] = useState<Record<string, boolean>>({});
  const cashOn = (r: Restaurant) => cash[r.id] ?? !!r.cash_allowed;
  async function toggleCash(r: Restaurant) {
    const allow = !cashOn(r);
    if (!confirm(allow
      ? `Permitir que "${r.name}" receba na entrega? Depois a loja liga dinheiro, cartão na maquininha ou os dois, em Configurações. A comissão desses pedidos entra na mensalidade dela.`
      : `Tirar a permissão de "${r.name}" receber na entrega, em dinheiro ou cartão? Os próximos pedidos serão pagos só pelo app.`)) return;
    setBusyId(r.id);
    const { error } = await supabase.rpc('admin_set_cash', { p_restaurant: r.id, p_allowed: allow });
    setBusyId(null);
    if (error) { toast.error(/admin_set_cash/.test(error.message) ? 'Rode o supabase-dinheiro.sql no SQL Editor para usar esta opção.' : error.message); return; }
    setCash(c => ({ ...c, [r.id]: allow }));
    toast.success(allow ? `Pagamento na entrega liberado para "${r.name}". A loja foi avisada.` : `Pagamento na entrega desativado para "${r.name}". A loja foi avisada.`);
  }

  async function handleFeature(restaurant: Restaurant, days: number) {
    setBusyId(restaurant.id);
    try {
      await setFeatured(restaurant.id, days);
      toast.success(days ? `"${restaurant.name}" em destaque por ${days} dias.` : `Destaque de "${restaurant.name}" removido.`);
      setFeaturingId(null);
    } catch (err: any) { toast.error(err.message); }
    finally { setBusyId(null); }
  }

  async function handleAction(action: 'pay' | 'suspend' | 'reactivate', restaurant: Restaurant) {
    setBusyId(restaurant.id);
    try {
      if (action === 'pay') { await registerPayment(restaurant); toast.success(`+30 dias registrado para "${restaurant.name}".`); }
      if (action === 'suspend') { await suspend(restaurant.id); toast.success(`"${restaurant.name}" suspenso.`); }
      if (action === 'reactivate') { await reactivate(restaurant.id); toast.success(`"${restaurant.name}" reativado.`); }
    } catch (err: any) { toast.error(err.message); }
    finally { setBusyId(null); }
  }

  if (authLoading || !user || user.role !== 'admin') return <AppLoading />;

  // Visão geral usa a tela toda no computador; as outras abas ficam numa coluna confortável.
  const wide = tab === 'visao' || tab === 'entregadores' || tab === 'funil' ? 'xl:max-w-none xl:px-8' : 'xl:max-w-5xl xl:px-8';

  const counts = {
    trial:     restaurants.filter(r => (r.subscription_status ?? 'trial') === 'trial').length,
    active:    restaurants.filter(r => r.subscription_status === 'active').length,
    past_due:  restaurants.filter(r => r.subscription_status === 'past_due').length,
    suspended: restaurants.filter(r => r.subscription_status === 'suspended').length,
  };

  return (
    <div className="min-h-screen bg-[#f5f3ef] xl:bg-[#f4f3ef] xl:pl-[260px]">
      <AdminSidebar tab={tab} onTab={setTab} name={user.name} onLogout={logout} />
      {/* Header */}
      <header className="bg-[#d90b12] xl:bg-[#f4f3ef]/95 xl:backdrop-blur xl:border-b xl:border-[#e7e3da] sticky top-0 z-10">
        <div className={`max-w-2xl lg:max-w-3xl ${wide} mx-auto safe-px py-3.5 flex items-center justify-between`}>
          <div className="hidden xl:block">
            <p className="text-[13px] text-[#6b6b6b]">Toda a rede PaPum</p>
            <h1 className="text-[28px] leading-tight font-black tracking-tight text-[#1a1a1a]">{DESK_LABEL[tab] ?? TABS.find(t => t.key === tab)?.label}</h1>
          </div>
          <Link to="/restaurantes" className="xl:hidden flex items-center gap-2 text-white font-bold">
            <span className="bg-white rounded-lg px-1.5 py-0.5 flex"><img src={logo} alt="" className="h-7 w-auto object-contain" /></span> Admin
          </Link>
          <div className="flex items-center gap-2">
            <NotificationBell userId={user.id} onOpen={n => {
              if (n.data?.kind === 'low_rating') { setTab('avaliacoes'); return true; }
              if (n.data?.kind === 'coupon_request') { setTab('cupons'); return true; }
              if (n.data?.kind === 'store_request') { setTab('solicitacoes'); return true; }
              if (n.data?.kind === 'courier_signup' || n.data?.kind === 'courier_late') { setTab('entregadores'); return true; }
              if (n.data?.kind === 'inactive_store') { setTab('receita'); return true; }
              return false;
            }} />
            <button onClick={logout} className="xl:hidden flex items-center gap-1 text-sm text-white/70 hover:text-white transition-colors">
              <LogOut size={14} /> Sair
            </button>
          </div>
        </div>
        <nav className="xl:hidden max-w-2xl lg:max-w-3xl mx-auto safe-px flex gap-1 overflow-x-auto sm:overflow-visible sm:flex-wrap pb-2 -mt-0.5">
          {TABS.map(t => {
            const I = t.icon;
            return (
              <button key={t.key} onClick={() => setTab(t.key)}
                className={`shrink-0 h-9 px-3.5 rounded-full text-sm font-semibold flex items-center gap-1.5 transition-colors ${
                  tab === t.key ? 'bg-white text-[#d90b12]' : 'text-white/85 hover:bg-white/10'
                }`}>
                <I size={15} /> {t.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className={`max-w-2xl lg:max-w-3xl ${wide} mx-auto safe-px py-5 xl:py-6 space-y-4`}>

        {tab === 'visao' && <AdminOverview onOpenReviews={() => setTab('avaliacoes')} onOpenStores={() => setTab('lojas')} />}

        {tab === 'receita' && <AdminRevenue />}

        {tab === 'cupons' && <AdminCoupons />}

        {tab === 'solicitacoes' && <><ChatbotAdmin /><AdminRequests /></>}

        {tab === 'entregadores' && <AdminCouriers />}

        {tab === 'funil' && <AdminFunnel />}

        {tab === 'avaliacoes' && <AdminReviews phones={Object.fromEntries(restaurants.map(r => [r.id, r.phone]))} />}

        {tab === 'ajustes' && (
          <>
        {/* Mensalidade */}
        <div className="bg-white rounded-2xl shadow-sm p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-[#999] font-medium">Mensalidade mensal</p>
            {editingFee ? (
              <div className="flex items-center gap-2 mt-1">
                <span className="text-sm text-[#888]">R$</span>
                <input
                  value={feeInput} onChange={e => setFeeInput(e.target.value)} inputMode="decimal"
                  className="border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm font-bold w-24 outline-none focus:border-[#d90b12] transition-all"
                />
                <button onClick={handleSaveFee} disabled={savingFee}
                  className="w-8 h-8 rounded-lg bg-[#d90b12] text-white flex items-center justify-center hover:bg-[#b8070d] disabled:opacity-50">
                  <Check size={14} />
                </button>
                <button onClick={() => { setEditingFee(false); setFeeInput(String(fee)); }}
                  className="w-8 h-8 rounded-lg bg-gray-100 text-[#777] flex items-center justify-center hover:bg-gray-200">
                  <X size={14} />
                </button>
              </div>
            ) : (
              <p className="text-xl font-black text-[#1a1a1a] mt-0.5">
                {formatPrice(fee)}
              </p>
            )}
          </div>
          {!editingFee && (
            <button onClick={() => setEditingFee(true)}
              className="flex items-center gap-1.5 text-xs font-semibold text-[#e8590c] hover:text-[#d90b12] bg-[#fff8e1] hover:bg-[#ffefbf] px-3 py-2 rounded-xl transition-colors shrink-0">
              <Pencil size={12} /> Editar
            </button>
          )}
        </div>

        {/* Comissão por pedido */}
        <AdminCommissionCard />
            <AdminCashCommission />
            <AdminCounterFee />
        <AdminSocialToggle />

        {/* Token MP do admin para receber mensalidades */}
        <div className="bg-white rounded-2xl shadow-sm p-4 space-y-3">
          <div className="flex items-center gap-2">
            <CreditCard size={15} className="text-[#e8590c]" />
            <p className="text-sm font-bold text-[#1a1a1a]">Recebimento de mensalidades</p>
          </div>
          <p className="text-xs text-[#999] leading-relaxed">
            Seu <strong>Access Token de Produção</strong> do Mercado Pago. Os pagamentos de mensalidade de todos os restaurantes serão direcionados à sua conta.
          </p>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <input
                type={showToken ? 'text' : 'password'}
                value={adminToken}
                onChange={e => setAdminToken(e.target.value)}
                placeholder={tokenConfigured ? 'Token salvo — cole um novo para trocar' : 'APP_USR-xxxxxxxxxxxxxxxx'}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 pr-10 text-sm font-mono outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all"
              />
              <button type="button" onClick={() => setShowToken(s => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#aaa] hover:text-[#555]">
                {showToken ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            <button onClick={handleSaveToken} disabled={savingToken}
              className="flex items-center gap-1 text-xs font-bold px-3 py-2 rounded-xl bg-[#d90b12] text-white hover:bg-[#b8070d] disabled:opacity-50 transition-colors shrink-0">
              <Check size={13} /> Salvar
            </button>
          </div>
          {tokenConfigured ? (
            <p className="text-[11px] text-[#e8590c] flex items-center gap-1">
              <CheckCircle2 size={11} /> Token configurado — pagamentos ativos
            </p>
          ) : (
            <p className="text-[11px] text-orange-600">Nenhum token configurado — mensalidades online desativadas.</p>
          )}
          <div className="pt-2 border-t border-gray-100 space-y-2">
            <p className="text-xs text-[#999] leading-relaxed">
              <strong>Public Key</strong> da mesma conta — ativa o pagamento com cartão dentro do app.
            </p>
            <div className="flex gap-2">
              <input
                value={publicKey}
                onChange={e => setPublicKey(e.target.value)}
                placeholder="APP_USR-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                className="flex-1 min-w-0 border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-mono outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all"
              />
              <button onClick={handleSavePublicKey} disabled={savingKey}
                className="flex items-center gap-1 text-xs font-bold px-3 py-2 rounded-xl bg-[#d90b12] text-white hover:bg-[#b8070d] disabled:opacity-50 transition-colors shrink-0">
                <Check size={13} /> Salvar
              </button>
            </div>
          </div>
        </div>

          </>
        )}

        {tab === 'lojas' && (
          <>
        {/* Linha de resumo rápido */}
        <div className="grid grid-cols-4 gap-2">
          {[
            { label: 'Em teste',  value: counts.trial,     bg: 'bg-white', num: 'text-blue-500' },
            { label: 'Ativos',    value: counts.active,    bg: 'bg-white', num: 'text-[#d90b12]' },
            { label: 'Vencidos',  value: counts.past_due,  bg: 'bg-white', num: 'text-orange-500' },
            { label: 'Suspensos', value: counts.suspended, bg: 'bg-white', num: 'text-red-500' },
          ].map(s => (
            <div key={s.label} className={`${s.bg} rounded-2xl p-3 text-center shadow-sm`}>
              <p className={`text-2xl font-black ${s.num}`}>{s.value}</p>
              <p className="text-[10px] text-[#999] font-semibold mt-0.5 leading-tight">{s.label}</p>
            </div>
          ))}
        </div>

        {/* Lista de estabelecimentos */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Store size={15} className="text-[#e8590c]" />
            <h2 className="font-bold text-[#1a1a1a] text-sm">Estabelecimentos <span className="text-[#6b6b6b] font-normal">({restaurants.length})</span></h2>
          </div>
          <div className="flex flex-wrap gap-1.5 mb-3">
            {STORE_FILTERS.map(({ key, label, test }) => (
              <button key={key} onClick={() => setListFilter(key)} aria-pressed={listFilter === key}
                className={`h-8 px-3 rounded-full text-xs font-semibold transition-colors ${
                  listFilter === key ? 'bg-[#d90b12] text-white' : 'bg-white text-[#5e5e5e] hover:bg-[#fff7dc]'
                }`}>
                {label} <span className="opacity-70">{restaurants.filter(test).length}</span>
              </button>
            ))}
          </div>

          {isLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map(i => <div key={i} className="h-16 rounded-2xl bg-white animate-pulse" />)}
            </div>
          ) : restaurants.length === 0 ? (
            <div className="text-center py-12 text-sm text-[#bbb]">Nenhum estabelecimento cadastrado.</div>
          ) : (
            <div className="bg-white rounded-2xl shadow-sm overflow-hidden divide-y divide-gray-50">
              {restaurants
                .filter(STORE_FILTERS.find(f => f.key === listFilter)!.test)
                .map((r, idx) => {
                const status = STATUS_META[r.subscription_status] ?? STATUS_META.trial;
                const isTrial = (r.subscription_status ?? 'trial') === 'trial';
                const refDate = isTrial ? r.trial_ends_at : r.subscription_active_until;
                const remaining = daysLeft(refDate);
                const expired = remaining !== null && remaining < 0;

                return (
                  <div key={r.id} style={{ animationDelay: `${idx * 30}ms` }}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 animate-fade-in-up">

                    {/* Status dot + info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${status.dot}`} />
                        <span className="font-semibold text-[#1a1a1a] text-sm truncate">{r.name}</span>
                        <span className={`text-[10px] font-bold shrink-0 ${status.text}`}>{status.label}</span>
                        {r.hidden_by_admin && (
                          <span className="text-[10px] font-bold shrink-0 px-1.5 py-0.5 rounded bg-gray-100 text-[#5e5e5e] flex items-center gap-0.5">
                            <EyeOff size={10} /> Oculta
                          </span>
                        )}
                        {cashOn(r) && (
                          <span className="text-[10px] font-bold shrink-0 px-1.5 py-0.5 rounded bg-[#e6f6ea] text-[#1b7a3a]">Na entrega</span>
                        )}
                        {isFeatured(r.featured_until) && (
                          <span className="text-[10px] font-bold shrink-0 px-1.5 py-0.5 rounded bg-[#d90b12] text-white flex items-center gap-0.5">
                            <Zap size={10} className="fill-[#ffd000] text-[#ffd000]" /> até {formatDate(r.featured_until!)}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 mt-0.5 ml-4 text-[11px] text-[#aaa]">
                        <Clock size={10} className={expired ? 'text-red-400' : 'text-[#e8590c]'} />
                        <span>{isTrial ? 'Teste' : 'Pago'} até {formatDate(refDate)}</span>
                        {!!r.rating_count && <RatingBadge avg={r.rating_avg} count={r.rating_count} className="ml-2" />}
                        {remaining !== null && (
                          <span className={`font-bold ${expired ? 'text-red-400' : remaining <= 5 ? 'text-orange-400' : 'text-[#e8590c]'}`}>
                            · {expired ? 'expirado' : `${remaining}d`}
                          </span>
                        )}
                      </div>
                      <p className={`flex items-center gap-1 mt-0.5 ml-4 text-[11px] font-semibold ${r.mp_oauth_connected ? 'text-[#1b7a3a]' : 'text-[#777]'}`}>
                        <CreditCard size={10} className="shrink-0" />
                        {r.mp_oauth_connected
                          ? `Mercado Pago conectado${r.mp_connected_at ? ` em ${formatDate(r.mp_connected_at)}` : ''}`
                          : 'Mercado Pago não conectado'}
                      </p>
                    </div>

                    {/* Ações */}
                    <div className="flex items-center gap-1.5 shrink-0 ml-4 sm:ml-0">
                      <button
                        onClick={() => setFeaturingId(r.id)} disabled={busyId === r.id}
                        title="Impulsionar (destaque)" aria-label="Impulsionar loja"
                        className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors disabled:opacity-40 ${
                          isFeatured(r.featured_until) ? 'bg-[#ffd000] text-[#1a1a1a]' : 'bg-[#fff3cc] text-[#d90b12] hover:bg-[#ffe8a3]'
                        }`}>
                        <Zap size={14} />
                      </button>
                      <button
                        onClick={() => void toggleCash(r)} disabled={busyId === r.id}
                        title={cashOn(r) ? 'Tirar pagamento na entrega' : 'Permitir pagamento na entrega (dinheiro e cartão)'}
                        aria-label={cashOn(r) ? 'Tirar pagamento na entrega' : 'Permitir pagamento na entrega (dinheiro e cartão)'} aria-pressed={cashOn(r)}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors disabled:opacity-40 ${
                          cashOn(r) ? 'bg-[#1b7a3a] text-white hover:bg-[#14602d]' : 'bg-gray-100 text-[#5e5e5e] hover:bg-gray-200'
                        }`}>
                        <Banknote size={14} />
                      </button>
                      <button
                        onClick={() => toggleHidden(r)} disabled={busyId === r.id}
                        title={r.hidden_by_admin ? 'Mostrar no app' : 'Ocultar do app'}
                        aria-label={r.hidden_by_admin ? 'Mostrar no app' : 'Ocultar do app'}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors disabled:opacity-40 ${
                          r.hidden_by_admin ? 'bg-gray-800 text-white hover:bg-gray-700' : 'bg-gray-100 text-[#5e5e5e] hover:bg-gray-200'
                        }`}>
                        {r.hidden_by_admin ? <Eye size={14} /> : <EyeOff size={14} />}
                      </button>
                      <button
                        onClick={() => handleAction('pay', r)} disabled={busyId === r.id}
                        title="Registrar pagamento (+30 dias)"
                        className="w-8 h-8 rounded-xl bg-[#d90b12] text-white flex items-center justify-center hover:bg-[#b8070d] transition-colors disabled:opacity-40">
                        <CheckCircle2 size={14} />
                      </button>
                      {r.subscription_status === 'suspended' ? (
                        <button
                          onClick={() => handleAction('reactivate', r)} disabled={busyId === r.id}
                          title="Reativar"
                          className="w-8 h-8 rounded-xl bg-[#fff3cc] text-[#d90b12] flex items-center justify-center hover:bg-[#ffe8a3] transition-colors disabled:opacity-40">
                          <RotateCcw size={14} />
                        </button>
                      ) : (
                        <button
                          onClick={() => handleAction('suspend', r)} disabled={busyId === r.id}
                          title="Suspender"
                          className="w-8 h-8 rounded-xl bg-red-50 text-red-400 flex items-center justify-center hover:bg-red-100 transition-colors disabled:opacity-40">
                          <Ban size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Legenda das ações */}
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-[#bbb] pb-2">
          <span className="flex items-center gap-1"><Zap size={11} /> Impulsionar</span>
          <span className="flex items-center gap-1"><Banknote size={11} /> Pagamento na entrega</span>
          <span className="flex items-center gap-1"><EyeOff size={11} /> Ocultar/mostrar</span>
          <span className="flex items-center gap-1"><CheckCircle2 size={11} /> +30 dias</span>
          <span className="flex items-center gap-1"><RotateCcw size={11} /> Reativar</span>
          <span className="flex items-center gap-1"><Ban size={11} /> Suspender</span>
        </div>
          </>
        )}
      </main>

      {/* Impulsionar: fora da lista, para nenhuma linha passar por cima */}
      {featuring && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={`Impulsionar ${featuring.name}`}>
          <button aria-label="Fechar" onClick={() => setFeaturingId(null)} className="absolute inset-0 bg-black/40 animate-fade-in cursor-default" />
          <div className="relative w-full sm:max-w-sm bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] animate-slide-up">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-full bg-[#ffd000] text-[#1a1a1a] flex items-center justify-center shrink-0"><Zap size={18} /></span>
              <div className="flex-1 min-w-0">
                <h2 className="font-black text-[#1a1a1a] leading-snug">Impulsionar {featuring.name}</h2>
                <p className="text-xs text-[#666] mt-1">A loja aparece no topo da lista com o selo Destaque.</p>
                {isFeatured(featuring.featured_until) && <p className="text-xs font-semibold text-[#d90b12] mt-1">Em destaque até {formatDate(featuring.featured_until!)}</p>}
              </div>
              <button onClick={() => setFeaturingId(null)} aria-label="Fechar" className="w-9 h-9 rounded-full bg-gray-100 text-[#555] flex items-center justify-center shrink-0"><X size={16} /></button>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-4">
              {[7, 15, 30].map(d => (
                <button key={d} onClick={() => handleFeature(featuring, d)} disabled={busyId === featuring.id}
                  className="h-12 rounded-xl bg-[#d90b12] text-white text-sm font-bold hover:bg-[#b8070d] disabled:opacity-50">{d} dias</button>
              ))}
            </div>
            {isFeatured(featuring.featured_until) && (
              <button onClick={() => handleFeature(featuring, 0)} disabled={busyId === featuring.id}
                className="mt-2 w-full h-11 rounded-xl bg-gray-100 text-[#555] text-sm font-semibold hover:bg-gray-200 disabled:opacity-50">Remover destaque</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
