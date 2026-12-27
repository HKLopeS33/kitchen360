import { catalogWords } from '../lib/categories';
import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Store, ToggleLeft, ToggleRight,
  Eye, Plus, Trash2, Pencil, X, Check,
  Package, UtensilsCrossed, EyeOff,
  Share2, ShieldCheck, Tag, Calendar, ChevronRight, ChevronUp, ChevronDown, GripVertical, CopyPlus, Percent, Clock,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../helpers/useAuth';
import { AppLoading } from '../components/AppLoading';
import { useKeepAwake } from '../helpers/useKeepAwake';
import { useMonthlyFee, useMyRestaurant } from '../helpers/useRestaurants';
import { useMenuItems } from '../helpers/useMenuItems';
import { useMyPromotions, type Promotion } from '../helpers/usePromotions';
import { Button } from '../components/Button';
import { ImageUpload } from '../components/ImageUpload';
import { OrdersPanel } from '../components/OrdersPanel';
import { NotificationBell } from '../components/NotificationBell';
import { OwnerMenu } from '../components/OwnerMenu';
import { RestaurantDetailsForm, type RestaurantDetails } from '../components/RestaurantDetailsForm';
import { ItemOptionsEditor } from '../components/ItemOptionsEditor';
import { CouponRequestCard } from '../components/CouponRequestCard';
import { isOpenNow, useNow } from '../helpers/storeHours';
import { NewOrderBanner } from '../components/OrderAlerts';
import { pctLabel, useCommissionPercent } from '../components/MercadoPagoConnect';
import { useNewOrderAlerts } from '../helpers/useNewOrderAlerts';
import { unlockAudio } from '../helpers/orderAlerts';
import type { MenuItem } from '../lib/supabase';
import { MenuHelpCard, sendStoreWishes } from '../components/StoreRequests';
import { WeekdayPicker, weekdaysLabel, timeLabel, hhmm, duplicateMenuItem, BulkPriceDialog } from '../components/MenuTools';
import logo from '../assets/logo.webp';
import { ShareStoreArt } from '../components/ShareStoreArt';
import { StoreSidebar, type DashTab } from '../components/StoreSidebar';
import { StoreHome } from '../components/StoreHome';

type Tab = DashTab;

export function RestaurantDashboard() {
  const { user, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { restaurant, isLoading: restaurantLoading, createRestaurant, toggleOpenToday } = useMyRestaurant(user?.id ?? null);
  const words = catalogWords(restaurant?.category);

  const [searchParams] = useSearchParams();
  const now = useNow();
  const initialTab = searchParams.get('aba');
  const [shareOpen, setShareOpen] = useState(searchParams.get('compartilhar') === '1');
  const [tab, setTab] = useState<Tab>(
    initialTab === 'cardapio' || initialTab === 'promocoes' || initialTab === 'pedidos' || initialTab === 'inicio' ? initialTab
      // No computador o painel abre na tela inicial; no celular, nos pedidos.
      : typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches ? 'inicio' : 'pedidos',
  );

  useKeepAwake();
  // Alertas de pedido novo: valem em qualquer aba do painel.
  const { alerts, acknowledge } = useNewOrderAlerts(restaurant?.id ?? null);
  const viewNewOrders = () => { acknowledge(); setTab('pedidos'); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  // O navegador só libera som depois do primeiro toque na página.
  useEffect(() => {
    window.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('keydown', unlockAudio);
    return () => { window.removeEventListener('pointerdown', unlockAudio); window.removeEventListener('keydown', unlockAudio); };
  }, []);

  // Adia a busca do cardápio até a aba "Cardápio" ser aberta — evita atraso na exibição inicial (Pedidos)
  const [menuLoaded, setMenuLoaded] = useState(false);
  useEffect(() => { if (tab === 'cardapio' || tab === 'promocoes') setMenuLoaded(true); }, [tab]);
  const { promotions, create: createPromo, update: updatePromo, toggle: togglePromo, remove: removePromo } = useMyPromotions(restaurant?.id ?? null);
  const { items: menuItems, isLoading: loadingMenu, createItem, updateItem, deleteItem, reorder, refetch: refetchMenu, refresh: refreshMenu } = useMenuItems(menuLoaded ? (restaurant?.id ?? null) : null);
  // Voltou para o cardápio: atualiza a quantidade restante dos itens.
  useEffect(() => { if (tab === 'cardapio' && menuLoaded) void refreshMenu(); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const [toggling, setToggling] = useState(false);

  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const { fee: monthlyFee } = useMonthlyFee();
  const commissionPct = useCommissionPercent();

  useEffect(() => {
    if (authLoading) return;
    if (!user) navigate('/login');
    else if (user.role === 'client') navigate('/restaurantes');
  }, [user, authLoading, navigate]);

  // Form cardápio
  const [showItemForm, setShowItemForm] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [savingItem, setSavingItem] = useState(false);
const EMPTY_ITEM = { name: '', description: '', price: '', category: '', image_url: '', available: true, weekdays: null as number[] | null, time_from: '', time_until: '', stock_left: '', stock_daily: '' };
  const [itemForm, setItemForm] = useState(EMPTY_ITEM);
  const [showBulk, setShowBulk] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);

  // A quantidade por item só aparece depois que o banco tem a coluna (supabase-estoque-itens.sql).
  const hasStock = menuItems.some(i => 'stock_left' in i) || (!!editingItem && 'stock_left' in editingItem);

  function openNewItem() {
    setEditingItem(null);
    setItemForm(EMPTY_ITEM);
    setShowItemForm(true);
  }
  function openEditItem(item: MenuItem) {
    setEditingItem(item);
    setItemForm({ name: item.name, description: item.description, price: String(item.price), category: item.category, image_url: item.image_url ?? '', available: item.available || !!item.sold_out,
      stock_left: item.stock_left != null ? String(item.stock_left) : '', stock_daily: item.stock_daily != null ? String(item.stock_daily) : '',
      weekdays: item.weekdays?.length ? item.weekdays : null, time_from: hhmm(item.time_from), time_until: hhmm(item.time_until) });
    setShowItemForm(true);    scrollToForm();
  }
  function scrollToForm() {
    setTimeout(() => document.getElementById('item-edit-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  }
  async function handleSaveItem(e: React.FormEvent) {
    e.preventDefault();
    if (!itemForm.name.trim()) { toast.error('Nome obrigatório'); return; }
    if (!itemForm.price || isNaN(Number(itemForm.price))) { toast.error('Preço inválido'); return; }
    const daily = itemForm.stock_daily.trim() ? Number(itemForm.stock_daily) : null;
    // Só a quantidade diária preenchida: hoje começa com ela.
    const left = itemForm.stock_left.trim() ? Number(itemForm.stock_left) : daily;
    if (left != null && (!Number.isInteger(left) || left < 0 || left > 9999)) { toast.error('A quantidade precisa ser um número inteiro, de 0 a 9999.'); return; }
    if (daily != null && (!Number.isInteger(daily) || daily < 1 || daily > 9999)) { toast.error('A quantidade diária precisa ser um número inteiro, de 1 a 9999.'); return; }
    setSavingItem(true);
    try {
      const hasCol = (k: string) => menuItems.some(i => k in i);
      // Só manda a quantidade que a loja mudou: um pedido pode ter entrado com o formulário aberto.
      const stock = !hasStock ? {} : {
        sold_out: false,
        ...(left !== (editingItem?.stock_left ?? null) ? { stock_left: left } : {}),
        ...(daily !== (editingItem?.stock_daily ?? null) ? { stock_daily: daily } : {}),
      };
      const today = new Date().getDay();
      const sched = {
        ...(hasCol('weekdays') || itemForm.weekdays ? { weekdays: itemForm.weekdays } : {}),
        ...(hasCol('time_from') || itemForm.time_from || itemForm.time_until ? { time_from: itemForm.time_from || null, time_until: itemForm.time_until || null } : {}),
      };
      // Com dias marcados, a disponibilidade de hoje segue os dias (o banco ajusta todo dia à meia-noite).
      const available = itemForm.weekdays ? itemForm.available && itemForm.weekdays.includes(today) : itemForm.available;
      const payload = { name: itemForm.name.trim(), description: itemForm.description.trim(), price: Number(itemForm.price), category: itemForm.category.trim() || 'Geral', image_url: itemForm.image_url || null, available, ...sched, ...stock };
      if (editingItem) { await updateItem(editingItem.id, payload); toast.success('Item atualizado!'); }
      else {
        // Item novo: o formulário continua aberto para cadastrar os complementos.
        const created = await createItem(payload);
        setEditingItem(created);
        scrollToForm();
        toast.success('Item adicionado! Se quiser, cadastre os complementos abaixo.');
        return;
      }
      setShowItemForm(false);
    } catch (err: any) { toast.error(err.message); }
    finally { setSavingItem(false); }
  }
  // Troca o item de lugar com o vizinho da mesma categoria.
  async function moveItem(item: MenuItem, dir: -1 | 1) {
    const list = [...menuItems];
    const same = list.filter(i => i.category === item.category);
    const other = same[same.findIndex(i => i.id === item.id) + dir];
    if (!other) return;
    const a = list.findIndex(i => i.id === item.id);
    const b = list.findIndex(i => i.id === other.id);
    [list[a], list[b]] = [list[b], list[a]];
    try { await reorder(list); } catch (err: any) { toast.error(err.message); }
  }

  // Ordem das categorias = ordem do primeiro item de cada uma.
  const catOrder = [...new Set(menuItems.map(i => i.category))];
  async function moveCategory(cat: string, dir: -1 | 1) {
    const order = [...catOrder]; const i = order.indexOf(cat), j = i + dir;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    try { await reorder(order.flatMap(c => menuItems.filter(it => it.category === c))); } catch (err: any) { toast.error(err.message); }
  }
  // Arrastar e soltar dentro da mesma categoria.
  async function dropOn(target: MenuItem) {
    const src = menuItems.find(i => i.id === dragId); setDragId(null);
    if (!src || src.id === target.id || src.category !== target.category) return;
    const list = menuItems.filter(i => i.id !== src.id);
    list.splice(list.findIndex(i => i.id === target.id) + (menuItems.indexOf(src) < menuItems.indexOf(target) ? 1 : 0), 0, src);
    try { await reorder(list); } catch (err: any) { toast.error(err.message); }
  }
  async function handleDuplicate(item: MenuItem) {
    try {
      const copy = await duplicateMenuItem(item, createItem);
      // Coloca a cópia logo abaixo do original.
      const list = menuItems.filter(i => i.id !== copy.id);
      list.splice(list.findIndex(i => i.id === item.id) + 1, 0, copy);
      await reorder(list).catch(() => {});
      toast.success('Item duplicado com os complementos. Edite o nome e o preço.');
      openEditItem(copy);
    } catch (err: any) { toast.error(err.message); }
  }

  async function handleDeleteItem(id: string) {
    if (!confirm('Remover este item?')) return;
    try { await deleteItem(id); toast.success('Item removido.'); }
    catch (err: any) { toast.error(err.message); }
  }

  async function handleCreate(values: RestaurantDetails) {
    if (!values.name) { toast.error('Nome obrigatório'); return; }
    if (!acceptedTerms) { toast.error('Você precisa aceitar a política de uso e assinatura para continuar.'); return; }
    try {
      const created = await createRestaurant({ ...values, accepted_terms_at: new Date().toISOString() } as any);
      if (created?.id) sendStoreWishes(created.id);
      toast.success('Restaurante cadastrado! Conecte o Mercado Pago em Configurações para receber online.');
      setTab('pedidos');
    } catch (err: any) { toast.error(err.message); }
  }

  async function handleToggle() {
    if (!restaurant) return;
    setToggling(true);
    try {
      const next = !restaurant.is_open_today;
      await toggleOpenToday(next);
      toast.success(next ? 'Aberto hoje!' : 'Fechado hoje.');
    } catch (err: any) { toast.error(err.message); }
    finally { setToggling(false); }
  }

  // Só bloqueia a renderização pela autenticação (rápida, já em cache de contexto).
  // O carregamento do restaurante exibe seu próprio skeleton, evitando tela em branco.
  if (authLoading || !user) return <AppLoading />;

  // Formulário do item: aparece logo abaixo do item em edição (ou no topo, para item novo).
  const editingInList = !!editingItem && menuItems.some(i => i.id === editingItem.id);
  const itemFormBlock = (
    <>
                {/* Formulário de item */}
                {showItemForm && (
                  <form onSubmit={handleSaveItem} className="border border-[#fff3cc] rounded-2xl p-4 mb-5 space-y-3 bg-[#fffcf2]">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-[#d90b12]">{editingItem ? 'Editar item' : 'Novo item'}</span>
                      <button type="button" onClick={() => setShowItemForm(false)} className="text-[#aaa] hover:text-[#555]"><X size={18} /></button>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="col-span-2">
                        <label className="block text-xs font-semibold text-[#333] mb-1">Nome *</label>
                        <input value={itemForm.name} onChange={e => setItemForm(f => ({ ...f, name: e.target.value }))} placeholder="Ex: Frango Grelhado" required
                          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[#d90b12] transition-all" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#333] mb-1">Preço (R$) *</label>
                        <input type="number" step="0.01" min="0" value={itemForm.price} onChange={e => setItemForm(f => ({ ...f, price: e.target.value }))} placeholder="0,00" required
                          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[#d90b12] transition-all" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#333] mb-1">Categoria</label>
                        <input value={itemForm.category} onChange={e => setItemForm(f => ({ ...f, category: e.target.value }))} placeholder="Pratos, Lanches, Sucos…"
                          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[#d90b12] transition-all" />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-xs font-semibold text-[#333] mb-1">Descrição</label>
                        <input value={itemForm.description} onChange={e => setItemForm(f => ({ ...f, description: e.target.value }))} placeholder="Breve descrição do item"
                          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[#d90b12] transition-all" />
                      </div>
                      <div className="col-span-2">
                        <ImageUpload currentUrl={itemForm.image_url || null} onUpload={url => setItemForm(f => ({ ...f, image_url: url }))} onRemove={() => setItemForm(f => ({ ...f, image_url: '' }))} folder="cardapio" aspectRatio="aspect-video" />
                      </div>
                      <div className="col-span-2 flex items-center gap-2">
                        <input type="checkbox" id="available" checked={itemForm.available} onChange={e => setItemForm(f => ({ ...f, available: e.target.checked }))} className="w-4 h-4 accent-[#d90b12]" />
                        <label htmlFor="available" className="text-sm text-[#555]">Disponível {words.in}</label>
                      </div>
                      {hasStock && (
                        <div className="col-span-2 rounded-xl border border-gray-100 bg-white p-3">
                          <p className="text-xs font-semibold text-[#333] mb-1.5 flex items-center gap-1"><Package size={13} className="text-[#e8590c]" /> Quantidade para vender (opcional)</p>
                          <div className="grid grid-cols-2 gap-3">
                            <label className="block text-[11px] text-[#666]">Restam agora
                              <input type="number" inputMode="numeric" min="0" max="9999" step="1" value={itemForm.stock_left} onChange={e => setItemForm(f => ({ ...f, stock_left: e.target.value }))} placeholder="Sem limite"
                                className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm text-[#1a1a1a] outline-none focus:border-[#d90b12]" />
                            </label>
                            <label className="block text-[11px] text-[#666]">Todo dia volta para
                              <input type="number" inputMode="numeric" min="1" max="9999" step="1" value={itemForm.stock_daily} onChange={e => setItemForm(f => ({ ...f, stock_daily: e.target.value }))} placeholder="Não repõe"
                                className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm text-[#1a1a1a] outline-none focus:border-[#d90b12]" />
                            </label>
                          </div>
                          <p className="text-[11px] text-[#777] mt-1.5">Cada pedido desconta. Quando chega a 0, o item fica esgotado. Para vender sem limite, deixe os dois vazios.</p>
                        </div>
                      )}
                      <div className="col-span-2 rounded-xl border border-gray-100 bg-white p-3 space-y-3">
                        <div>
                          <p className="text-xs font-semibold text-[#333] mb-1.5 flex items-center gap-1"><Calendar size={13} className="text-[#e8590c]" /> Dias em que aparece</p>
                          <WeekdayPicker value={itemForm.weekdays} onChange={v => setItemForm(f => ({ ...f, weekdays: v }))} />
                          <p className="text-[11px] text-[#999] mt-1">Ex.: feijoada só no sábado. Nos outros dias o item some sozinho.</p>
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-[#333] mb-1.5 flex items-center gap-1"><Clock size={13} className="text-[#e8590c]" /> Horário (opcional)</p>
                          <div className="flex items-center gap-2">
                            <input type="time" value={itemForm.time_from} onChange={e => setItemForm(f => ({ ...f, time_from: e.target.value }))} className="flex-1 border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#d90b12]" />
                            <span className="text-xs text-[#888]">até</span>
                            <input type="time" value={itemForm.time_until} onChange={e => setItemForm(f => ({ ...f, time_until: e.target.value }))} className="flex-1 border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#d90b12]" />
                            {(itemForm.time_from || itemForm.time_until) && <button type="button" onClick={() => setItemForm(f => ({ ...f, time_from: '', time_until: '' }))} className="text-[#aaa]" aria-label="Limpar horário"><X size={16} /></button>}
                          </div>
                          <p className="text-[11px] text-[#999] mt-1">Ex.: almoço das 11:00 às 14:00. Fora desse horário o item não aparece.</p>
                        </div>
                      </div>
                    </div>
                    <Button type="submit" fullWidth loading={savingItem} size="sm">
                      <Check size={15} /> {editingItem ? 'Salvar alterações' : `Adicionar ${words.Title === 'Cardápio' ? 'ao cardápio' : 'aos produtos'}`}
                    </Button>
                  </form>
                )}
                {showItemForm && editingItem && (
                  <div className="-mt-3 mb-5"><ItemOptionsEditor menuItemId={editingItem.id} /></div>
                )}
                {showItemForm && !editingItem && (
                  <p className="-mt-3 mb-5 text-xs text-[#888] px-1">Depois de adicionar o item, você pode cadastrar complementos (ex.: escolha do pão, adicionais com preço).</p>
                )}

    </>
  );

  return (
    <div className="min-h-screen bg-[#f7f5f0] xl:pl-[88px] 2xl:pl-[348px]">
      <NewOrderBanner alerts={alerts} onView={viewNewOrders} />
      <StoreSidebar store={restaurant} tab={tab} onTab={setTab} onToggleOpen={handleToggle} toggling={toggling}
        newOrders={alerts.length} onShare={() => setShareOpen(true)} />
      {/* Header */}
      <header className="bg-white border-b border-gray-100 sticky top-0 z-40">
        <div className={`max-w-2xl lg:max-w-3xl ${tab === 'pedidos' || tab === 'inicio' ? 'xl:max-w-none xl:px-8' : 'xl:max-w-4xl'} mx-auto safe-px py-4 flex items-center justify-between`}>
          <Link to="/restaurantes" className="flex items-center gap-2 text-[#d90b12] font-bold text-lg xl:hidden">
            <img src={logo} alt="PaPum" className="h-10 w-auto object-contain" />
          </Link>
          <div className="hidden xl:block min-w-0">
            <p className="text-[12px] font-semibold text-[#999] truncate">{restaurant?.name}</p>
            <h1 className="text-[22px] font-black text-[#1a1a1a] leading-tight">{tab === 'inicio' ? 'Início' : tab === 'pedidos' ? 'Gestor de pedidos' : tab === 'cardapio' ? `Editor de ${words.Title.toLowerCase()}` : 'Promoções'}</h1>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/restaurantes"
              className="text-sm text-[#777] hover:text-[#d90b12] hidden sm:flex items-center gap-1 transition-colors mr-1">
              <Eye size={15} /> Ver restaurantes
            </Link>
            <NotificationBell
              userId={user.id}
              onOpen={(n) => {
                if (n.type === 'new_order' || n.type === 'order_status') { viewNewOrders(); return true; }
                if (n.data?.kind === 'chat' && n.data?.order_id) { setTab('pedidos'); navigate(`/meu-restaurante?chat=${n.data.order_id}`); return true; }
                return false;
              }}
            />
            <OwnerMenu />
          </div>
        </div>
      </header>

      <main className={`max-w-2xl lg:max-w-3xl ${tab === 'pedidos' || tab === 'inicio' ? 'xl:max-w-none xl:px-8' : 'xl:max-w-4xl'} mx-auto safe-px py-6`}>

        {/* Cabeçalho com nome + status */}
        <div className={`flex items-center justify-between mb-5 ${restaurant ? '2xl:hidden' : ''}`}>
          <div>
            <h1 className="text-2xl font-black text-[#1a1a1a]">
              {restaurant ? restaurant.name : 'Meu Restaurante'}
            </h1>
            <p className="text-sm text-[#e8590c]">Floresta - PE</p>
          </div>

          {/* Toggle status — sempre visível */}
          {restaurant && (
            <button
              onClick={handleToggle}
              disabled={toggling}
              className={`flex items-center gap-2 text-sm font-bold px-4 py-2.5 rounded-2xl border-2 transition-all disabled:opacity-50 ${
                restaurant.is_open_today
                  ? 'border-[#1b7a3a] bg-[#e6f6ea] text-[#1b7a3a]'
                  : 'border-red-300 bg-red-50 text-red-600'
              }`}
            >
              {restaurant.is_open_today
                ? <><ToggleRight size={20} /> Aberto</>
                : <><ToggleLeft size={20} /> Fechado</>}
            </button>
          )}
        </div>

        {/* Chave ligada, mas fora do horário: o cliente vê "Fechado" */}
        {restaurant?.is_open_today && !isOpenNow(restaurant, now) && (
          <div className="mt-3 rounded-xl bg-[#fff3cc] border border-[#f5dc9a] px-3 py-2 text-xs text-[#7a4d00]">
            Fora do horário de funcionamento ({restaurant.open_time?.slice(0, 5)}–{restaurant.close_time?.slice(0, 5)}): os clientes veem a loja como <b>fechada</b> até {restaurant.open_time?.slice(0, 5)}. Para mudar o horário, vá em Configurações → Dados do estabelecimento.
          </div>
        )}

        {/* Skeleton de carregamento */}
        {restaurantLoading ? (
          <div className="bg-white rounded-2xl p-6 space-y-3">
            <div className="h-5 bg-gray-100 rounded w-1/3" />
            <div className="h-12 bg-gray-100 rounded" />
            <div className="h-12 bg-gray-100 rounded" />
          </div>
        ) : !restaurant ? (
          /* Primeiro acesso — ainda não tem restaurante cadastrado */
          <div className="bg-white rounded-2xl shadow-sm p-6">
            <h2 className="font-bold text-[#1a1a1a] mb-5 flex items-center gap-2">
              <Store size={18} className="text-[#e8590c]" /> Cadastre seu estabelecimento
            </h2>
            <RestaurantDetailsForm
              restaurant={null}
              onSubmit={handleCreate}
              submitLabel="Cadastrar restaurante"
              submitDisabled={!acceptedTerms}
            >

              {/* Resumo da política de assinatura + aceite */}
              <div className="bg-[#fffbef] border border-[#f0e6cf] rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={17} className="text-[#e8590c]" />
                  <h3 className="font-bold text-sm text-[#1a1a1a]">Como funciona o uso da plataforma</h3>
                </div>
                <p className="text-xs text-[#666] leading-relaxed">
                  Você terá <strong className="text-[#d90b12]">15 dias grátis</strong> para cadastrar seus produtos e
                  testar vendas reais. Depois desse período, o plano é uma
                  <strong className="text-[#d90b12]"> mensalidade de R$ {Number(monthlyFee).toFixed(2).replace('.', ',')}</strong> mais
                  <strong className="text-[#d90b12]"> {pctLabel(commissionPct)} sobre os pedidos pagos pelo app</strong>, separados
                  automaticamente pelo Mercado Pago. O mesmo plano vale para todos os estabelecimentos.
                </p>
                <p className="text-xs text-[#33536e] bg-[#eef6ff] border border-[#bfe0ff] rounded-xl p-2.5 leading-relaxed">
                  <strong className="text-[#0b5cad]">Mercado Pago obrigatório:</strong> depois do cadastro, conecte sua conta Mercado Pago em
                  Configurações. Sem ela, a loja não recebe pagamentos online.
                </p>
                <p className="text-xs text-[#666] leading-relaxed">
                  A loja é responsável pela qualidade dos produtos, pelas licenças (alvará, vigilância sanitária), pela venda de itens que
                  exigem receita ou autorização e por <strong>não vender bebida alcoólica a menores de 18 anos</strong>.
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  <Link to="/termo-estabelecimento" target="_blank" className="text-xs font-semibold text-[#e8590c] hover:text-[#d90b12] hover:underline">
                    Ler o Termo do Estabelecimento →
                  </Link>
                  <Link to="/politica-assinatura" target="_blank" className="text-xs font-semibold text-[#e8590c] hover:text-[#d90b12] hover:underline">
                    Política de uso e assinatura →
                  </Link>
                </div>
                <label className="flex items-start gap-2.5 pt-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={e => setAcceptedTerms(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded accent-[#d90b12] cursor-pointer"
                  />
                  <span className="text-xs text-[#555] leading-relaxed">
                    Li e aceito o <strong>Termo do Estabelecimento</strong> e a <strong>política de uso e assinatura</strong>, incluindo o
                    teste de 15 dias, a mensalidade, a comissão, as regras de cupons e as responsabilidades da loja.
                  </span>
                </label>
              </div>

            </RestaurantDetailsForm>
          </div>
        ) : (
          <>
            {restaurant.hidden_by_admin && (
              <div className="mb-4 rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-800 animate-fade-in-up">
                <strong>Sua loja está oculta no app.</strong> Os clientes não veem nem fazem pedidos até a
                administração reativar. Fale com o suporte pelo WhatsApp (87) 99971-0850.
              </div>
            )}

            {/* Indicador de assinatura — botão compacto */}
            {(() => {
              const status = restaurant.subscription_status ?? 'trial';
              const isTrial = status === 'trial';
              const refDate = isTrial ? restaurant.trial_ends_at : restaurant.subscription_active_until;
              const remaining = refDate ? Math.ceil((new Date(refDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24)) : null;
              const expired = remaining !== null && remaining < 0;
              const suspended = status === 'suspended';

              let dot = 'bg-[#e8590c]';
              let label = 'Assinatura ativa';
              if (suspended || expired) { dot = 'bg-red-500'; label = suspended ? 'Conta suspensa' : 'Acesso vencido'; }
              else if (isTrial) { dot = 'bg-blue-400'; label = `Teste — ${remaining ?? 0}d restantes`; }
              else if (remaining !== null && remaining <= 10) { dot = 'bg-yellow-400'; label = `Vence em ${remaining}d`; }

              return (
                <Link to="/assinatura"
                  className="2xl:hidden flex items-center gap-2 mb-4 self-start bg-white rounded-xl shadow-sm px-3 py-2 border border-gray-100 hover:border-[#e8590c] hover:bg-[#fffcf3] transition-all animate-fade-in-up">
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dot} ${(suspended || expired) ? 'animate-pulse' : ''}`} />
                  <span className="text-xs font-semibold text-[#444]">{label}</span>
                  <ChevronRight size={13} className="text-[#aaa] ml-0.5" />
                </Link>
              );
            })()}

            {/* Compartilhar link da loja */}
            <div className="bg-white rounded-2xl shadow-sm p-4 mb-5 flex 2xl:hidden items-center gap-3 animate-fade-in-up">
              <div className="w-10 h-10 rounded-xl bg-[#fff3cc] flex items-center justify-center shrink-0">
                <Share2 size={18} className="text-[#e8590c]" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-bold text-sm text-[#1a1a1a]">Compartilhe sua loja</p>
                <p className="text-xs text-[#999] truncate">Arte para stories e status + link da sua página</p>
              </div>
              <button
                onClick={() => setShareOpen(true)}
                className="shrink-0 flex items-center gap-1.5 text-xs font-bold px-3.5 py-2.5 rounded-xl bg-[#d90b12] text-white hover:bg-[#b8070d] transition-colors"
              >
                <Share2 size={14} /> Compartilhar
              </button>
            </div>

            {/* Tabs de navegação */}
            {shareOpen && <ShareStoreArt store={restaurant} onClose={() => setShareOpen(false)} />}
            <div className="flex xl:hidden bg-white rounded-2xl shadow-sm p-1.5 gap-1 mb-5">
              {([
                { key: 'pedidos',   label: 'Pedidos',    icon: <Package size={15} /> },
                { key: 'cardapio',  label: words.Title,   icon: <UtensilsCrossed size={15} /> },
                { key: 'promocoes', label: 'Promoções',  icon: <Tag size={15} /> },
              ] as { key: Tab; label: string; icon: React.ReactNode }[]).map(t => (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key)}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-200 ${
                    tab === t.key
                      ? 'bg-gradient-to-b from-[#c4080f] to-[#d90b12] text-white shadow-[0_2px_10px_rgba(217,11,18,0.28)]'
                      : 'text-[#777] hover:text-[#d90b12] hover:bg-[#f7f5f0]'
                  }`}
                >
                  {t.icon} {t.label}
                </button>
              ))}
            </div>

            {/* ── ABA PEDIDOS ── */}
            {tab === 'inicio' && <StoreHome restaurantId={restaurant.id} ownerName={user.name ?? undefined} promotions={promotions} onTab={setTab} />}
            {tab === 'pedidos' && <OrdersPanel restaurantId={restaurant.id} />}

            {/* ── ABA CARDÁPIO ── */}
            {tab === 'cardapio' && (
              <div className="bg-white rounded-2xl shadow-sm p-6">
                <MenuHelpCard restaurantId={restaurant.id} />
                <div className="flex items-center justify-between mb-5">
                  <h2 className="font-bold text-[#1a1a1a] flex items-center gap-2">
                    <UtensilsCrossed size={18} className="text-[#e8590c]" /> {words.Title}
                    <span className="text-xs font-normal text-[#aaa]">({menuItems.length} itens)</span>
                  </h2>
                  <div className="flex items-center gap-2">
                    {menuItems.length > 0 && (
                      <button onClick={() => setShowBulk(true)}
                        className="flex items-center gap-1.5 border border-gray-200 text-[#555] text-sm font-semibold px-3 py-2 rounded-xl hover:border-[#d90b12] hover:text-[#d90b12]">
                        <Percent size={15} /> <span className="hidden sm:inline">Ajustar</span> preços
                      </button>
                    )}
                    <button onClick={openNewItem}
                      className="flex items-center gap-1.5 bg-[#d90b12] text-white text-sm font-semibold px-3 py-2 rounded-xl hover:bg-[#b8070d] transition-colors">
                      <Plus size={15} /> Novo item
                    </button>
                  </div>
                </div>

                {showItemForm && !editingInList && <div className="mb-5">{itemFormBlock}</div>}

                {loadingMenu ? (
                  <div className="space-y-2">{[1,2,3].map(i => <div key={i} className="skeleton h-14" />)}</div>
                ) : menuItems.length === 0 ? (
                  <p className="text-sm text-[#aaa] text-center py-8">Nenhum item ainda. Adicione o primeiro!</p>
                ) : (
                  <div className="space-y-5">
                    {showBulk && <BulkPriceDialog items={menuItems} onClose={() => setShowBulk(false)} onDone={refetchMenu} />}
                    <p className="text-xs text-[#888] -mt-1">Arraste os itens (ou use as setas) para escolher a ordem em que aparecem para o cliente. As setas ao lado do nome da categoria mudam a ordem das categorias.</p>
                    {catOrder.map(cat => [cat, menuItems.filter(i => i.category === cat)] as const).map(([cat, list], ci) => (
                      <div key={cat}>
                        <div className="flex items-center justify-between mb-2 px-1">
                          <p className="text-[11px] font-black uppercase tracking-widest text-[#e8590c]">{cat}</p>
                          <div className="flex items-center">
                            <button aria-label={`Subir categoria ${cat}`} disabled={ci === 0} onClick={() => moveCategory(cat, -1)} className="w-7 h-6 flex items-center justify-center text-[#999] hover:text-[#d90b12] disabled:opacity-25"><ChevronUp size={16} /></button>
                            <button aria-label={`Descer categoria ${cat}`} disabled={ci === catOrder.length - 1} onClick={() => moveCategory(cat, 1)} className="w-7 h-6 flex items-center justify-center text-[#999] hover:text-[#d90b12] disabled:opacity-25"><ChevronDown size={16} /></button>
                          </div>
                        </div>
                        <div className="space-y-2">
                          {list.map((item, idx) => (
                            <React.Fragment key={item.id}>
                            <div draggable onDragStart={() => setDragId(item.id)} onDragEnd={() => setDragId(null)}
                              onDragOver={e => { if (dragId && menuItems.find(i => i.id === dragId)?.category === item.category) e.preventDefault(); }}
                              onDrop={e => { e.preventDefault(); dropOn(item); }}
                              className={`flex items-center gap-3 p-3 rounded-xl border transition-shadow ${dragId === item.id ? 'opacity-40' : ''} ${item.available ? 'border-gray-100 bg-white' : 'border-gray-100 bg-gray-50 opacity-60'}`}>
                              <GripVertical size={16} className="text-[#ccc] cursor-grab shrink-0 hidden sm:block" aria-hidden />
                              <div className="flex flex-col shrink-0 -my-1">
                                <button aria-label={`Subir ${item.name}`} disabled={idx === 0} onClick={() => moveItem(item, -1)} className="w-7 h-6 flex items-center justify-center text-[#999] hover:text-[#d90b12] disabled:opacity-25"><ChevronUp size={16} /></button>
                                <button aria-label={`Descer ${item.name}`} disabled={idx === list.length - 1} onClick={() => moveItem(item, 1)} className="w-7 h-6 flex items-center justify-center text-[#999] hover:text-[#d90b12] disabled:opacity-25"><ChevronDown size={16} /></button>
                              </div>
                              {item.image_url && <img src={item.image_url} alt={item.name} className="w-12 h-12 object-cover rounded-lg shrink-0" />}
                              <div className="flex-1 min-w-0">
                                <p className="font-semibold text-sm text-[#1a1a1a] truncate">{item.name}</p>
                                <p className="text-xs text-[#e8590c]">R$ {Number(item.price).toFixed(2).replace('.', ',')}{!item.image_url && <span className="text-[#c08a2e]"> · sem foto</span>}</p>
                                {item.stock_left != null && (
                                  <p className={`text-[11px] font-semibold flex items-center gap-1 mt-0.5 ${item.stock_left === 0 ? 'text-[#d90b12]' : 'text-[#7a5300]'}`}><Package size={11} /> {item.stock_left === 0 ? 'Esgotado' : item.stock_left === 1 ? 'Resta 1' : `Restam ${item.stock_left}`}{item.stock_daily != null && ` · ${item.stock_daily} por dia`}</p>
                                )}
                                {(weekdaysLabel(item.weekdays) || timeLabel(item.time_from, item.time_until)) && (
                                  <p className="text-[11px] text-[#7a5300] flex items-center gap-1 mt-0.5"><Calendar size={11} /> {[weekdaysLabel(item.weekdays), timeLabel(item.time_from, item.time_until)].filter(Boolean).join(' · ')}</p>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button onClick={() => handleDuplicate(item)} aria-label={`Duplicar ${item.name}`} title="Duplicar" className="w-8 h-8 flex items-center justify-center text-[#aaa] hover:text-[#d90b12] transition-colors"><CopyPlus size={15} /></button>
                                <button onClick={() => openEditItem(item)} aria-label={`Editar ${item.name}`} className="w-8 h-8 flex items-center justify-center text-[#aaa] hover:text-[#d90b12] transition-colors"><Pencil size={15} /></button>
                                <button onClick={() => handleDeleteItem(item.id)} className="w-8 h-8 flex items-center justify-center text-[#aaa] hover:text-red-500 transition-colors"><Trash2 size={15} /></button>
                              </div>
                            </div>
                            {showItemForm && editingItem?.id === item.id && <div id="item-edit-form" className="pt-1 pb-2">{itemFormBlock}</div>}
                            </React.Fragment>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ── ABA PROMOÇÕES ── */}
            {tab === 'promocoes' && (
              <PromotionsTab
                restaurantId={restaurant.id}
                words={words}
                promotions={promotions}
                menuItems={menuItems}
                onCreate={createPromo}
                onUpdate={updatePromo}
                onToggle={togglePromo}
                onRemove={removePromo}
              />
            )}

          </>
        )}
      </main>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-componente: aba de Promoções
// ─────────────────────────────────────────────────────────────────────────────

type PromoForm = {
  menu_item_id: string;
  title: string; description: string; type: Promotion['type'];
  badge: string; original_price: string; promo_price: string; discount: string; ends_at: string;
};

const EMPTY_PROMO: PromoForm = {
  menu_item_id: '', title: '', description: '', type: 'promo',
  badge: '', original_price: '', promo_price: '', discount: '', ends_at: '',
};

const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;
const round2 = (n: number) => Math.round(n * 100) / 100;

// "Válida até" é o fim do dia escolhido, no horário de Brasília.
const endOfDayBrasilia = (date: string) => new Date(`${date}T23:59:59-03:00`).toISOString();
const toDateInput = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }) : '';

function promoStatus(p: Promotion): { label: string; cls: string } {
  if (!p.is_active) return { label: 'Pausada', cls: 'bg-gray-100 text-[#888]' };
  if (p.ends_at && new Date(p.ends_at).getTime() <= Date.now()) return { label: 'Encerrada', cls: 'bg-red-50 text-red-500' };
  return { label: 'Ativa', cls: 'bg-[#e6f6ea] text-[#1b7a3a]' };
}

function PromotionsTab({ restaurantId, words, promotions, menuItems, onCreate, onUpdate, onToggle, onRemove }: {
  restaurantId: string;
  words: ReturnType<typeof catalogWords>;
  promotions: Promotion[];
  menuItems: MenuItem[];
  onCreate: (v: any) => Promise<any>;
  onUpdate: (id: string, v: Partial<Promotion>) => Promise<any>;
  onToggle: (id: string, active: boolean) => Promise<any>;
  onRemove: (id: string) => Promise<void>;
}) {
  // null = fechado · 'new' = criando · id = editando
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<PromoForm>(EMPTY_PROMO);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const linkedItem = menuItems.find(i => i.id === form.menu_item_id) ?? null;
  const basePrice = linkedItem ? Number(linkedItem.price) : Number(form.original_price) || 0;
  const promoNum = Number(form.promo_price) || 0;
  const autoBadge = basePrice > 0 && promoNum > 0 && promoNum < basePrice
    ? `${Math.round((1 - promoNum / basePrice) * 100)}% OFF` : '';

  // Limite: 3 promoções por mês, cada uma com até 2 dias (o banco garante; aqui só avisa).
  const PROMO_LIMIT = 3;
  const ymd = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Recife' });
  const todayStr = ymd(new Date()), tomorrowStr = ymd(new Date(Date.now() + 86400000));
  const monthKey = todayStr.slice(0, 7);
  const usedThisMonth = promotions.filter(p => p.starts_at && ymd(new Date(p.starts_at)).slice(0, 7) === monthKey).length;
  const limitReached = usedThisMonth >= PROMO_LIMIT;
  const openNew = () => {
    if (limitReached) { toast.error(`Você já criou ${PROMO_LIMIT} promoções este mês. Poderá criar outra no dia 1º.`); return; }
    setForm({ ...EMPTY_PROMO, ends_at: tomorrowStr }); setEditing('new');
  };
  const openEdit = (p: Promotion) => {
    const item = menuItems.find(i => i.id === p.menu_item_id);
    const base = item ? Number(item.price) : Number(p.original_price) || 0;
    setForm({
      menu_item_id: item ? item.id : '',
      title: p.title,
      description: p.description ?? '',
      type: p.type,
      badge: p.badge ?? '',
      original_price: p.original_price != null ? String(p.original_price) : '',
      promo_price: p.promo_price != null ? String(p.promo_price) : '',
      discount: base > 0 && p.promo_price ? String(Math.round((1 - Number(p.promo_price) / base) * 100)) : '',
      ends_at: toDateInput(p.ends_at),
    });
    setEditing(p.id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const close = () => { setEditing(null); setForm(EMPTY_PROMO); };

  const pickItem = (id: string) => {
    const item = menuItems.find(i => i.id === id);
    setForm(f => {
      const next = { ...f, menu_item_id: id };
      if (!item) return next;
      const base = Number(item.price);
      // Mantém o % de desconto já digitado ao trocar de item.
      const pct = Number(f.discount);
      return {
        ...next,
        title: f.title.trim() && f.title !== menuItems.find(i => i.id === f.menu_item_id)?.name ? f.title : item.name,
        original_price: String(base),
        promo_price: pct > 0 && pct < 100 ? String(round2(base * (1 - pct / 100))) : f.promo_price,
      };
    });
  };

  const setDiscount = (v: string) => {
    const pct = Number(v);
    setForm(f => ({
      ...f, discount: v,
      promo_price: basePrice > 0 && pct > 0 && pct < 100 ? String(round2(basePrice * (1 - pct / 100))) : f.promo_price,
    }));
  };
  const setPromoPrice = (v: string) => {
    const price = Number(v);
    setForm(f => ({
      ...f, promo_price: v,
      discount: basePrice > 0 && price > 0 && price < basePrice ? String(Math.round((1 - price / basePrice) * 100)) : '',
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = form.title.trim() || linkedItem?.name || '';
    if (!title) { toast.error('Informe o título da promoção'); return; }
    if (linkedItem && !(promoNum > 0 && promoNum < Number(linkedItem.price))) {
      toast.error(`O preço promocional precisa ser menor que ${brl(Number(linkedItem.price))}.`);
      return;
    }
    const values = {
      title,
      description: form.description.trim() || null,
      type: form.type,
      badge: form.badge.trim() || autoBadge || null,
      menu_item_id: linkedItem?.id ?? null,
      original_price: linkedItem ? Number(linkedItem.price) : (form.original_price ? Number(form.original_price) : null),
      promo_price: form.promo_price ? round2(Number(form.promo_price)) : null,
      image_url: linkedItem?.image_url ?? null,
      ends_at: endOfDayBrasilia(form.ends_at && form.ends_at <= tomorrowStr ? form.ends_at : tomorrowStr),
    };
    setSaving(true);
    try {
      if (editing && editing !== 'new') {
        await onUpdate(editing, values);
        toast.success('Promoção atualizada!');
      } else {
        await onCreate({ ...values, restaurant_id: restaurantId, starts_at: new Date().toISOString(), is_active: true });
        toast.success(linkedItem ? `Promoção publicada! ${linkedItem.name} já aparece com o novo preço.` : 'Promoção publicada!');
      }
      close();
    } catch (err: any) { toast.error(err.message); }
    finally { setSaving(false); }
  };

  const handleRemove = async (id: string) => {
    if (!confirm('Remover esta promoção?')) return;
    setBusyId(id);
    try { await onRemove(id); toast.success('Promoção removida.'); if (editing === id) close(); }
    catch (err: any) { toast.error(err.message); }
    finally { setBusyId(null); }
  };

  const handleToggle = async (p: Promotion) => {
    setBusyId(p.id);
    try {
      await onToggle(p.id, !p.is_active);
      toast.success(p.is_active ? 'Promoção pausada.' : 'Promoção ativada!');
    } catch (err: any) { toast.error(err.message); }
    finally { setBusyId(null); }
  };

  const TYPE_LABEL: Record<string, string> = { promo: 'Promoção', combo: 'Combo', desconto: 'Desconto' };
  const inputCls = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all';
  const availableItems = menuItems.filter(i => i.available || i.id === form.menu_item_id);

  return (
    <div className="space-y-4">
      <CouponRequestCard restaurantId={restaurantId} menuItems={menuItems} />
      <div className="flex items-center justify-between">
        <h2 className="font-bold text-[#1a1a1a] flex items-center gap-2">
          <Tag size={18} className="text-[#e8590c]" /> Promoções
          <span className="text-xs font-normal text-[#aaa]">({promotions.length})</span>
        </h2>
        {editing === null && (
          <div className="flex items-center">
          <span className={`text-xs font-semibold mr-1 ${limitReached ? 'text-red-600' : 'text-[#888]'}`}>{usedThisMonth}/{PROMO_LIMIT} no mês</span>
          <button
            onClick={openNew}
            disabled={limitReached}
            title={limitReached ? 'Limite de promoções do mês atingido' : undefined}
            className="flex items-center gap-1.5 text-sm font-bold text-white bg-[#d90b12] hover:bg-[#b8070d] px-3 py-2 rounded-xl transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Plus size={15} /> Nova promoção
          </button>
          </div>
        )}
      </div>

      {/* Formulário (criar / editar) */}
      {editing !== null && (
        <form onSubmit={handleSubmit} className="bg-white rounded-2xl shadow-sm p-5 space-y-4 border border-[#fff3cc] animate-scale-in">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-[#d90b12]">{editing === 'new' ? 'Nova promoção' : 'Editar promoção'}</h3>
            <button type="button" onClick={close} aria-label="Fechar" className="w-8 h-8 rounded-full flex items-center justify-center text-[#999] hover:bg-gray-100">
              <X size={16} />
            </button>
          </div>

          {/* Item do cardápio */}
          <div>
            <label className="text-xs font-semibold text-[#555] mb-1 block">{words.Item} em promoção</label>
            <select value={form.menu_item_id} onChange={e => pickItem(e.target.value)} className={inputCls}>
              <option value="">Nenhum: só divulgação (combo, aviso…)</option>
              {availableItems.map(i => (
                <option key={i.id} value={i.id}>{i.name} — {brl(Number(i.price))}</option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-[#999]">
              {linkedItem
                ? `Enquanto a promoção estiver ativa, o ${words.item} aparece ${words.in} com o novo preço e o cliente paga esse valor.`
                : 'Sem item, a promoção só aparece como destaque e não muda nenhum preço.'}
            </p>
          </div>

          {/* Preço */}
          {linkedItem ? (
            <div className="rounded-xl bg-[#fffbf0] border border-[#fff3cc] p-3 space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-[#777]">Preço normal</span>
                <span className="font-bold text-[#1a1a1a]">{brl(Number(linkedItem.price))}</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#555] mb-1 block">Desconto (%)</label>
                  <input type="number" inputMode="numeric" min="1" max="99" value={form.discount}
                    onChange={e => setDiscount(e.target.value)} placeholder="Ex: 20" className={inputCls} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#555] mb-1 block">Preço promocional (R$) *</label>
                  <input type="number" inputMode="decimal" step="0.01" value={form.promo_price}
                    onChange={e => setPromoPrice(e.target.value)} placeholder="Ex: 19.90" className={inputCls} />
                </div>
              </div>
              {autoBadge && (
                <p className="text-xs text-[#d90b12]">
                  Cliente vê <span className="line-through text-[#aaa]">{brl(basePrice)}</span>{' '}
                  <strong className="text-orange-500">{brl(promoNum)}</strong> · economia de {brl(basePrice - promoNum)}
                </p>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-[#555] mb-1 block">Preço original (R$)</label>
                <input type="number" inputMode="decimal" step="0.01" value={form.original_price}
                  onChange={e => setForm(f => ({ ...f, original_price: e.target.value }))} placeholder="Ex: 25.00" className={inputCls} />
              </div>
              <div>
                <label className="text-xs font-semibold text-[#555] mb-1 block">Preço promocional (R$)</label>
                <input type="number" inputMode="decimal" step="0.01" value={form.promo_price}
                  onChange={e => setForm(f => ({ ...f, promo_price: e.target.value }))} placeholder="Ex: 19.90" className={inputCls} />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="text-xs font-semibold text-[#555] mb-1 block">Título {linkedItem ? '' : '*'}</label>
              <input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                placeholder={linkedItem ? linkedItem.name : 'Ex: Combo do dia, 2 por 1 no almoço...'} className={inputCls} />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#555] mb-1 block">Tipo</label>
              <select value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value as Promotion['type'] }))} className={inputCls}>
                <option value="promo">Promoção</option>
                <option value="combo">Combo</option>
                <option value="desconto">Desconto</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-[#555] mb-1 block">Selo</label>
              <input value={form.badge} onChange={e => setForm(f => ({ ...f, badge: e.target.value }))}
                placeholder={autoBadge || 'Ex: 20% OFF, COMBO'} className={inputCls} />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className="text-xs font-semibold text-[#555] mb-1 flex items-center gap-1"><Calendar size={11} /> Válida até</label>
              <div className="grid grid-cols-2 gap-2">
                {[{ v: todayStr, l: 'Só hoje' }, { v: tomorrowStr, l: 'Até amanhã' }].map(o => (
                  <button key={o.v} type="button" onClick={() => setForm(f => ({ ...f, ends_at: o.v }))}
                    className={`rounded-xl border-2 py-2.5 text-sm font-bold ${(form.ends_at || tomorrowStr) === o.v ? 'border-[#d90b12] bg-[#fff3cc] text-[#d90b12]' : 'border-gray-200 text-[#777]'}`}>{o.l}</button>
                ))}
              </div>
              <p className="text-[11px] text-[#999] mt-1">Cada promoção dura no máximo 2 dias.</p>
            </div>
            <div className="col-span-2">
              <label className="text-xs font-semibold text-[#555] mb-1 block">Descrição</label>
              <textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                placeholder="Itens incluídos, regras, horários..." rows={2} className={`${inputCls} resize-none`} />
            </div>
          </div>

          <div className="flex gap-2">
            <Button type="submit" loading={saving} size="sm">{editing === 'new' ? 'Publicar promoção' : 'Salvar alterações'}</Button>
            <button type="button" onClick={close} className="px-4 py-2 text-sm text-[#777] hover:text-[#333] transition-colors">Cancelar</button>
          </div>
        </form>
      )}

      {/* Lista */}
      {promotions.length === 0 && editing === null ? (
        <div className="text-center py-12 bg-white rounded-2xl shadow-sm">
          <Tag size={32} className="mx-auto text-[#ddd] mb-3" />
          <p className="text-sm text-[#bbb]">Nenhuma promoção criada ainda.</p>
          <p className="text-xs text-[#ccc] mt-1">Escolha um {words.item} e dê um desconto para atrair mais clientes!</p>
        </div>
      ) : (
        <div className="space-y-3">
          {promotions.map(p => {
            const item = menuItems.find(i => i.id === p.menu_item_id);
            const st = promoStatus(p);
            const busy = busyId === p.id;
            return (
              <div key={p.id} className={`bg-white rounded-2xl shadow-sm p-4 ${editing === p.id ? 'ring-2 ring-[#d90b12]/20' : ''}`}>
                <div className="flex items-start gap-3">
                  {(item?.image_url || p.image_url) && (
                    <img src={item?.image_url ?? p.image_url ?? ''} alt="" className="w-12 h-12 rounded-xl object-cover shrink-0" />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[#1a1a1a]">{p.title}</span>
                      {p.badge && <span className="text-[10px] font-black bg-orange-50 text-orange-500 px-1.5 py-0.5 rounded-full">{p.badge}</span>}
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
                    </div>
                    <p className="text-[11px] text-[#999] mt-0.5">
                      {p.menu_item_id
                        ? (item ? <>{words.Title === 'Cardápio' ? 'No cardápio' : 'Produto'}: <strong className="text-[#555]">{item.name}</strong></> : words.Item)
                        : `${TYPE_LABEL[p.type]} · só divulgação`}
                    </p>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                      {p.promo_price != null && (
                        <>
                          {(item?.price ?? p.original_price) != null && (
                            <span className="text-xs text-[#bbb] line-through">{brl(Number(item?.price ?? p.original_price))}</span>
                          )}
                          <span className="text-sm font-black text-[#d90b12]">{brl(Number(p.promo_price))}</span>
                        </>
                      )}
                      {p.ends_at && (
                        <span className="text-[11px] text-[#999] flex items-center gap-0.5">
                          <Calendar size={10} /> até {new Date(p.ends_at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 mt-3 pt-3 border-t border-gray-50">
                  <button onClick={() => handleToggle(p)} disabled={busy}
                    className={`flex-1 h-9 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 ${p.is_active ? 'bg-gray-100 text-[#555] hover:bg-gray-200' : 'bg-[#fff3cc] text-[#d90b12] hover:bg-[#ffe9a8]'}`}>
                    {p.is_active ? <><EyeOff size={14} /> Pausar</> : <><Eye size={14} /> Ativar</>}
                  </button>
                  <button onClick={() => openEdit(p)} disabled={busy}
                    className="flex-1 h-9 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 bg-[#d90b12] text-white hover:bg-[#b8070d] transition-colors disabled:opacity-40">
                    <Pencil size={14} /> Editar
                  </button>
                  <button onClick={() => handleRemove(p.id)} disabled={busy} aria-label="Remover promoção"
                    className="w-9 h-9 rounded-xl bg-red-50 text-red-400 flex items-center justify-center hover:bg-red-100 transition-colors disabled:opacity-40 shrink-0">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
