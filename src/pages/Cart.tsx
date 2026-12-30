import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Minus, Plus, Trash2, ShoppingCart, ArrowLeft, Store,
  FileText, CreditCard, Smartphone, Banknote, Home, Briefcase, MapPin, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../components/Button';
import { useCart, lineSummary } from '../helpers/useCart';
import { useAuth, isGuest } from '../helpers/useAuth';
import { returnTo } from '../helpers/afterLogin';
import { reasonOf, STEP, track } from '../helpers/track';
import { shippingStatus, useShippingRule } from '../helpers/freeShipping';
import { FreeShippingBar } from '../components/FreeShippingBar';
import { createOrder } from '../helpers/useOrders';
import { guestOrdersAllowed, hasStoredSession, invokeFunction, supabase } from '../lib/supabase';
import { translateError } from '../lib/errorMessages';
import { getMpDeviceId, loadMpDevice } from '../helpers/mpDevice';
import { useSavedAddresses } from '../helpers/savedAddresses';
import { NeighborhoodField } from '../helpers/neighborhoods';
import { useFirstOrderOffer, firstOrderDiscount } from '../helpers/firstOrder';
import { codeDiscount, type AppliedCode } from '../helpers/discountCodes';
import { CodeField } from '../components/CodeField';
import { useCourierFeeQuote } from '../helpers/couriers';
import { ChangeField, readChange } from '../components/Cash';

type PaymentMethod = 'pix' | 'credit_card' | 'cash' | 'card'; // card = maquininha, na entrega

const PAYMENT_OPTIONS: { id: PaymentMethod; label: string; desc: string; icon: React.ReactNode }[] = [
  { id: 'pix',         label: 'PIX',              desc: 'Aprovação imediata',         icon: <Smartphone size={20} /> },
  { id: 'credit_card', label: 'Cartão pelo app',   desc: 'Crédito à vista ou em até 12x', icon: <CreditCard size={20} /> },
];

const CASH_OPTION: (typeof PAYMENT_OPTIONS)[number] = { id: 'cash', label: 'Dinheiro', desc: 'Você paga na entrega', icon: <Banknote size={20} /> };
const CARD_DELIVERY_OPTION: (typeof PAYMENT_OPTIONS)[number] = { id: 'card', label: 'Cartão na entrega', desc: 'O entregador leva a maquininha', icon: <CreditCard size={20} /> };
const payLater = (m: PaymentMethod) => m === 'cash' || m === 'card';

// Telefone com DDD (10 ou 11 dígitos), aceitando +55 na frente.
const phoneDigits = (p: string | null | undefined) => (p ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
const validPhone = (p: string | null | undefined) => /^[1-9]{2}\d{8,9}$/.test(phoneDigits(p));
const maskPhone = (p: string) => {
  const d = p.replace(/\D/g, '').replace(/^55(?=\d{11})/, '').slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  const rest = d.slice(2), cut = d.length === 11 ? 5 : 4;
  return `(${d.slice(0, 2)}) ${rest.slice(0, cut)}${rest.length > cut ? '-' + rest.slice(cut) : ''}`;
};

function formatPrice(p: number) { return `R$ ${Number(p).toFixed(2).replace('.', ',')}`; }

/* O que a pessoa já digitou: continua aqui se ela sair para entrar na conta ou voltar ao cardápio. */
const DRAFT = 'papum-rascunho';
type Draft = Partial<Record<'address' | 'houseNumber' | 'reference' | 'neighborhood' | 'notes' | 'name' | 'phone', string>>;
const readDraft = (): Draft => { try { return JSON.parse(sessionStorage.getItem(DRAFT) || '{}') ?? {}; } catch { return {}; } };
/** Pedido feito: a observação era só dele. */
const dropNotes = () => { try { sessionStorage.setItem(DRAFT, JSON.stringify({ ...readDraft(), notes: '' })); } catch { /* ignore */ } };

export function Cart() {
  const { items, removeItem, updateQty, clearCart, totalPrice, totalItems, restaurantId } = useCart();
  const { user, updateProfile, startGuest, isLoading: authLoading } = useAuth();
  const [draft] = useState(readDraft);
  const navigate = useNavigate();
  const shippingRule = useShippingRule(restaurantId);
  const freeShipping = shippingStatus(shippingRule, totalPrice).free;
  const firstOffer = useFirstOrderOffer(user?.id ?? 'anon');
  // Cupom com código não soma com o de primeiro pedido: vale o maior (mesma regra do banco).
  const [coupon, setCoupon] = useState<AppliedCode | null>(null);
  useEffect(() => { setCoupon(null); }, [restaurantId]);
  const [offerGone, setOfferGone] = useState(false); // este WhatsApp já pediu antes
  const autoDisc = offerGone ? 0 : firstOrderDiscount(firstOffer, totalPrice);
  const couponDisc = codeDiscount(coupon, totalPrice);
  const useCode = couponDisc > autoDisc;
  const firstDisc = useCode ? 0 : autoDisc;
  const discount = useCode ? couponDisc : autoDisc;
  // Entregador PaPum: parte da taxa paga pelo cliente (o banco confere e soma no pedido).
  const courierQuote = useCourierFeeQuote(restaurantId, totalPrice);
  const deliveryFee = courierQuote?.enabled ? courierQuote.client : 0;
  const finalTotal = Math.round((totalPrice - discount + deliveryFee) * 100) / 100;

  const [address, setAddress] = useState(draft.address ?? user?.address ?? '');
  const [houseNumber, setHouseNumber] = useState(draft.houseNumber ?? '');
  const [reference, setReference] = useState(draft.reference ?? '');
  const [neighborhood, setNeighborhood] = useState(draft.neighborhood ?? '');
  const saved = useSavedAddresses(user?.id);
  const [saveAs, setSaveAs] = useState('');
  const [pickedLabel, setPickedLabel] = useState<string | null>(null);
  const pick = (a: { label: string; street: string; number: string; reference: string; neighborhood?: string }) => {
    setNeighborhood(a.neighborhood ?? ''); setAddress(a.street); setHouseNumber(a.number); setReference(a.reference); setPickedLabel(a.label); setSaveAs('');
  };
  // Abre o carrinho já com o último endereço usado.
  useEffect(() => { if (saved.list.length && !pickedLabel && !houseNumber) pick(saved.list[0]); }, [saved.list.length]);

  // Preenche automaticamente com o endereço cadastrado no perfil do cliente
  useEffect(() => { loadMpDevice(); }, []);

  useEffect(() => {
    if (user?.address && !address) setAddress(user.address);
  }, [user]);
  const [notes, setNotes] = useState(draft.notes ?? '');
  // Pede o WhatsApp uma vez quando a conta não tem: assim a loja acha o cliente nas conversas.
  const [askPhone, setAskPhone] = useState(false);
  const guest = isGuest(user);
  useEffect(() => { if (user && !guest && !validPhone(user.phone)) setAskPhone(true); }, [user, guest]);
  const [phone, setPhone] = useState(draft.phone ?? '');
  // Pedido sem cadastro: nome e WhatsApp aqui mesmo, sem criar senha.
  const [name, setName] = useState(draft.name ?? '');
  const [guestOk, setGuestOk] = useState<boolean | null>(null);
  useEffect(() => { if (!authLoading && !user) void guestOrdersAllowed().then(setGuestOk); }, [authLoading, user]);
  const [editGuest, setEditGuest] = useState(false);
  const askGuest = (!user && !authLoading && !!guestOk) || (guest && (editGuest || !validPhone(user?.phone)));
  const changeGuest = () => { setName(user?.name ?? ''); setPhone(maskPhone(phoneDigits(user?.phone))); setEditGuest(true); };
  useEffect(() => {
    try { sessionStorage.setItem(DRAFT, JSON.stringify({ address, houseNumber, reference, neighborhood, notes, name, phone })); } catch { /* ignore */ }
  }, [address, houseNumber, reference, neighborhood, notes, name, phone]);
  // Erro mostrado embaixo do campo que falta.
  const [bad, setBad] = useState<{ field: string; text: string } | null>(null);
  const problem = (field: string) => bad?.field === field && <p id={`${field}-erro`} role="alert" className="mt-1.5 text-sm font-semibold text-[#b8070d]">{bad.text}</p>;
  const goLogin = (to: '/login' | '/register') => { returnTo('/cart'); navigate(to); };
  // Funil: abriu o carrinho.
  useEffect(() => {
    if (!authLoading && restaurantId) track(STEP.cart, restaurantId, { items: totalItems, total: totalPrice });
  }, [authLoading, restaurantId, totalItems]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('pix');
  const [change, setChange] = useState<string | null>(null); // "troco para"
  const [loading, setLoading] = useState(false);
  const acceptsCash = !!shippingRule?.cash_allowed && !!shippingRule?.cash_enabled;
  const acceptsCardDelivery = !!shippingRule?.cash_allowed && !!shippingRule?.card_delivery_enabled;
  useEffect(() => { if (shippingRule) setPaymentMethod(m => ((m === 'cash' && !acceptsCash) || (m === 'card' && !acceptsCardDelivery) ? 'pix' : m)); }, [shippingRule, acceptsCash, acceptsCardDelivery]);

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (user?.role === 'restaurant_owner') { toast.error('Contas de estabelecimento não podem fazer pedidos.'); return; }
    if (!restaurantId) { toast.error('Restaurante não identificado'); return; }
    setBad(null);
    const info = { items: totalItems, total: finalTotal };
    const stop = (reason: string, field: string, text: string) => {
      track(STEP.submit, restaurantId, { ...info, reason });
      setBad({ field, text });
      const el = document.getElementById(field) ?? document.getElementById(`${field}-outro`);
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el?.focus({ preventScroll: true });
      toast.error(text);
    };
    if (!address.trim()) return stop('falta_endereco', 'rua', 'Informe a rua da entrega.');
    if (!houseNumber.trim()) return stop('falta_numero', 'numero', 'Informe o número da casa (ou S/N).');
    if (!neighborhood.trim()) return stop('falta_bairro', 'bairro', 'Informe o bairro.');
    if (askGuest && name.trim().length < 2) return stop('falta_nome', 'guest-name', 'Informe seu nome.');
    if ((askGuest || askPhone) && !validPhone(phone)) return stop('falta_telefone', 'client-phone', 'Informe seu WhatsApp com DDD.');
    const changeFor = paymentMethod === 'cash' ? readChange(change, finalTotal) : null;
    if (changeFor === undefined) return stop('troco', 'change-for', 'Confira o valor para o troco.');
    // Tem conta neste aparelho, mas ela ainda não abriu: não pode virar pedido sem cadastro.
    if (!user && (authLoading || hasStoredSession())) return stop('conta_carregando', 'enviar', 'Sua conta ainda está abrindo. Confira a internet e toque de novo.');
    if (!user && !(guestOk ?? await guestOrdersAllowed())) {
      track(STEP.submit, restaurantId, { ...info, reason: 'precisa_entrar' });
      toast('Entre ou crie sua conta para terminar. Seu carrinho e seu endereço ficam guardados.');
      goLogin('/login');
      return;
    }
    track(STEP.submit, restaurantId, info);

    setLoading(true);
    try {
      let buyer = user;
      if (!buyer) buyer = await startGuest(name.trim(), maskPhone(phone));
      else if (askGuest) { await updateProfile({ name: name.trim(), phone: maskPhone(phone) }); buyer = { ...buyer, name: name.trim(), phone: maskPhone(phone) }; }
      setEditGuest(false);
      const label = saveAs.trim() || pickedLabel || (isGuest(buyer) ? 'Meu endereço' : '');
      if (label) saved.save({ label, street: address.trim(), number: houseNumber.trim(), reference: reference.trim(), neighborhood: neighborhood.trim() }, buyer.id);
      // O desconto de primeiro pedido vale uma vez por WhatsApp: avisa antes de fechar com outro total.
      if (askGuest && firstDisc > 0) {
        const { data: offer, error: offerError } = await supabase.rpc('first_order_offer');
        if (!offerError && !offer) {
          setOfferGone(true);
          const text = 'Este WhatsApp já fez pedido no PaPum, então o desconto de primeiro pedido não vale. Confira o novo total e toque de novo.';
          track(STEP.submit, restaurantId, { ...info, reason: 'desconto_ja_usado' });
          setBad({ field: 'enviar', text });
          toast.error(text);
          return;
        }
      }
      if (askPhone && !validPhone(buyer.phone)) await updateProfile({ phone: maskPhone(phone) }).catch(() => {}); // sem telefone salvo o pedido segue igual
      // 1. Cria o pedido no banco
      const order = await createOrder({
        restaurantId,
        clientId: buyer.id,
        clientName: buyer.name,
        clientEmail: buyer.email ?? '',
        items: items.map(ci => ({
          id: ci.item.id,
          name: ci.item.name,
          category: ci.item.category,
          price: ci.unitPrice,
          quantity: ci.quantity,
          ...(ci.options.length ? { options: ci.options } : {}),
          ...(ci.note ? { note: ci.note } : {}),
        })),
        total: totalPrice,
        deliveryAddress: [address.trim(), `Nº ${houseNumber.trim()}`, `Bairro ${neighborhood.trim()}`, reference.trim() && `Ref.: ${reference.trim()}`].filter(Boolean).join(' · '),
        notes: notes.trim(),
        paymentMethod,
        changeFor,
        discountCode: useCode ? coupon!.code : null,
      });

      track(STEP.order, restaurantId, { items: totalItems, total: Number(order.total), orderId: order.id });

      // Dinheiro ou cartão na entrega: não tem pagamento agora, o pedido já foi para a loja.
      if (payLater(paymentMethod)) {
        clearCart(); dropNotes();
        toast.success('Pedido enviado para a loja!');
        navigate(`/pedido/${order.id}`, { replace: true });
        return;
      }

      // Cartão: o formulário seguro do Mercado Pago abre na tela de pagamento.
      if (paymentMethod !== 'pix') {
        clearCart(); dropNotes();
        navigate(`/pagamento-pendente/${order.id}`, { replace: true });
        return;
      }

      // Pix: gera o QR Code (valores vêm do pedido salvo no banco).
      const { data, error } = await invokeFunction('create-payment', {
        body: { orderId: order.id, paymentMethod, deviceId: getMpDeviceId() },
      });
      if (error || data?.error || !data?.pix) {
        const text = data?.error ?? 'Não foi possível gerar o Pix. Tente de novo.';
        track(STEP.order, restaurantId, { reason: 'pix_falhou', detail: text, orderId: order.id });
        setBad({ field: 'enviar', text });
        toast.error(text);
        return;
      }
      clearCart(); dropNotes();
      navigate(`/pagamento-pendente/${order.id}`, { replace: true, state: { pix: data.pix } });

    } catch (err: any) {
      const text = translateError(err, 'Erro ao finalizar pedido. Tente de novo.');
      track(STEP.submit, restaurantId, { ...info, reason: reasonOf(text), detail: text });
      setBad({ field: 'enviar', text }); // fica escrito perto do botão; o aviso do topo some
      toast.error(err.message || 'Erro ao finalizar pedido');
    } finally {
      setLoading(false);
    }
  };

  if (user?.role === 'restaurant_owner') {
    return (
      <div className="min-h-screen bg-[#f7f5f0] flex flex-col items-center justify-center gap-4 px-4 text-center">
        <ShoppingCart size={64} className="text-gray-200" />
        <h2 className="text-2xl font-bold text-[#333]">Indisponível para estabelecimentos</h2>
        <p className="text-[#888]">Contas de estabelecimento não podem fazer pedidos nem pagamentos. Use uma conta de cliente para comprar.</p>
        <Link to="/restaurantes" className="mt-2 bg-gradient-to-b from-[#c4080f] to-[#d90b12] text-white px-8 py-3 rounded-xl font-semibold shadow-[0_2px_10px_rgba(217,11,18,0.28)] hover:brightness-110 active:scale-95 transition-all">
          Voltar
        </Link>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="min-h-screen bg-[#f7f5f0] flex flex-col items-center justify-center gap-4 px-4">
        <ShoppingCart size={64} className="text-gray-200" />
        <h2 className="text-2xl font-bold text-[#333]">Seu carrinho está vazio</h2>
        <p className="text-[#888] text-center">Escolha um restaurante e adicione itens ao carrinho</p>
        <Link to="/restaurantes" className="mt-2 bg-gradient-to-b from-[#c4080f] to-[#d90b12] text-white px-8 py-3 rounded-xl font-semibold shadow-[0_2px_10px_rgba(217,11,18,0.28)] hover:brightness-110 active:scale-95 transition-all">
          Ver restaurantes
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f7f5f0]">
      <header className="bg-white border-b border-gray-100 sticky top-0 z-10">
        <div className="max-w-2xl lg:max-w-3xl mx-auto safe-px py-4 flex items-center gap-3">
          <button onClick={() => navigate(-1)} className="text-[#555] hover:text-[#1a1a1a]">
            <ArrowLeft size={22} />
          </button>
          <span className="font-bold text-[#1a1a1a] flex-1">
            Carrinho · {totalItems} {totalItems === 1 ? 'item' : 'itens'}
          </span>
          <button onClick={clearCart} className="text-xs text-red-400 hover:text-red-600 font-medium transition-colors">
            Limpar
          </button>
        </div>
      </header>

      <div className="max-w-2xl lg:max-w-3xl mx-auto safe-px py-6 space-y-4">
        {restaurantId && (
          <Link to={`/restaurantes/${restaurantId}`}
            className="flex items-center gap-2 text-sm text-[#d90b12] font-semibold hover:underline">
            <Store size={15} /> Adicionar mais itens
          </Link>
        )}

        {/* Itens */}
        <div className="bg-white rounded-3xl shadow-[0_2px_16px_rgba(40,20,10,0.06)] divide-y divide-[#f2efe9] overflow-hidden animate-fade-in-up">
          {items.map((line, idx) => { const { item, quantity } = line; const summary = lineSummary(line); return (
            <div key={line.key} style={{ animationDelay: `${idx * 50}ms` }} className="flex items-center gap-3 p-4 animate-fade-in-up">
              {item.image_url ? (
                <img src={item.image_url} alt={item.name} className="w-14 h-14 object-cover rounded-2xl shrink-0 ring-1 ring-[#f2efe9]" />
              ) : (
                <div className="w-14 h-14 rounded-2xl bg-[#fff3cc] flex items-center justify-center shrink-0">
                  <ShoppingCart size={20} className="text-[#e8590c]" />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <h3 className="font-bold text-[#1a1a1a] text-sm truncate">{item.name}</h3>
                {summary && <p className="text-[11px] text-[#777] mt-0.5 line-clamp-2">{summary}</p>}
                <p className="text-xs text-[#aaa] font-medium mt-0.5">{formatPrice(line.unitPrice)} · un.</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 bg-[#f7f5f0] rounded-full p-1">
                <button onClick={() => updateQty(line.key, quantity - 1)}
                  className="w-7 h-7 rounded-full bg-white text-[#d90b12] flex items-center justify-center shadow-sm hover:bg-[#fff3cc] transition-colors">
                  <Minus size={13} />
                </button>
                <span className="font-black text-[#d90b12] w-5 text-center text-sm">{quantity}</span>
                <button onClick={() => updateQty(line.key, quantity + 1)}
                  className="w-7 h-7 rounded-full bg-[#d90b12] text-white flex items-center justify-center shadow-sm hover:bg-[#b8070d] transition-colors">
                  <Plus size={13} />
                </button>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0 w-20">
                <span className="font-black text-[#d90b12] text-sm">{formatPrice(line.unitPrice * quantity)}</span>
                <button onClick={() => removeItem(line.key)} className="text-gray-300 hover:text-red-400 transition-colors">
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ); })}
        </div>

        <FreeShippingBar rule={shippingRule} total={totalPrice} />

        {/* Resumo de valores */}
        <div className="bg-white rounded-3xl shadow-[0_2px_16px_rgba(40,20,10,0.06)] p-5 space-y-2.5 animate-fade-in-up">
          <div className="flex justify-between text-sm">
            <span className="text-[#999] font-medium">Subtotal</span>
            <span className="text-[#444] font-semibold">{formatPrice(totalPrice)}</span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-[#999] font-medium">Taxa de entrega</span>
            {courierQuote?.enabled
              ? (deliveryFee > 0 ? <span className="text-[#444] font-semibold">{formatPrice(deliveryFee)}</span> : <span className="text-[#1b7a3a] font-bold">Grátis</span>)
              : freeShipping
                ? <span className="text-[#1b7a3a] font-bold">Grátis</span>
                : <span className="text-[#e8590c] font-semibold">A combinar</span>}
          </div>
          {firstDisc > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-[#1b7a3a] font-semibold">🎁 {String(firstOffer!.percent).replace('.', ',')}% OFF 1º pedido</span>
              <span className="text-[#1b7a3a] font-bold">− {formatPrice(firstDisc)}</span>
            </div>
          )}
          {useCode && (
            <div className="flex justify-between text-sm">
              <span className="text-[#1b7a3a] font-semibold">Cupom {coupon!.code} ({String(coupon!.percent).replace('.', ',')}%)</span>
              <span className="text-[#1b7a3a] font-bold">− {formatPrice(couponDisc)}</span>
            </div>
          )}
          <CodeField restaurantId={restaurantId} subtotal={totalPrice} applied={coupon} onChange={setCoupon}
            note={!coupon || useCode ? undefined : totalPrice < coupon.min ? `Vale para pedidos a partir de ${formatPrice(coupon.min)}.` : 'O desconto de primeiro pedido é maior e já está aplicado.'} />
          <div className="border-t border-dashed border-[#f0e6cf] pt-2.5 flex justify-between items-center">
            <span className="text-[#1a1a1a] font-bold">Total</span>
            <span className="text-2xl font-black text-[#d90b12]">{formatPrice(finalTotal)}</span>
          </div>
        </div>

        {/* Checkout */}
        <form noValidate onSubmit={handleCheckout} onChange={() => { if (bad) setBad(null); }} className="bg-white rounded-3xl p-6 shadow-[0_2px_16px_rgba(40,20,10,0.06)] space-y-5 animate-fade-in-up">
          <h2 className="font-black text-[#1a1a1a] text-lg flex items-center gap-2">
            <FileText size={18} className="text-[#e8590c]" /> Dados da entrega
          </h2>

          {/* Endereços salvos */}
          {saved.list.length > 0 && (
            <div className="flex gap-2 overflow-x-auto -mx-1 px-1 pb-1">
              {saved.list.map(a => {
                const Icon = /casa/i.test(a.label) ? Home : /trabalho/i.test(a.label) ? Briefcase : MapPin;
                const on = pickedLabel === a.label;
                return (
                  <span key={a.label} className={`shrink-0 flex items-center rounded-full border text-sm font-semibold ${on ? 'border-[#d90b12] bg-[#fff1f1] text-[#d90b12]' : 'border-gray-200 text-[#444]'}`}>
                    <button type="button" onClick={() => pick(a)} className="flex items-center gap-1.5 pl-3 pr-1.5 py-2">
                      <Icon size={15} /> {a.label}
                    </button>
                    <button type="button" aria-label={`Apagar ${a.label}`} onClick={() => { saved.remove(a.label); if (on) setPickedLabel(null); }}
                      className="pr-2.5 py-2 text-[#aaa] hover:text-red-600"><X size={13} /></button>
                  </span>
                );
              })}
              <button type="button" onClick={() => { setAddress(''); setHouseNumber(''); setReference(''); setNeighborhood(''); setPickedLabel(null); }}
                className="shrink-0 rounded-full border border-dashed border-gray-300 text-sm text-[#777] px-3 py-2">+ Novo</button>
            </div>
          )}

          {/* Endereço */}
          <div>
            <label htmlFor="rua" className="block text-sm font-semibold text-[#333] mb-1.5">Endereço de entrega *</label>
            <input id="rua" autoComplete="address-line1" value={address} onChange={e => setAddress(e.target.value)}
              placeholder="Rua" required
              className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all"
            />
            {problem('rua')}
          </div>
          <div className="grid grid-cols-[110px_1fr] gap-3">
            <div>
              <label htmlFor="numero" className="block text-sm font-semibold text-[#333] mb-1.5">Número *</label>
              <input id="numero" value={houseNumber} onChange={e => setHouseNumber(e.target.value)} placeholder="Ex: 123 ou S/N" required
                className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all" />
            </div>
            <div>
              <label htmlFor="referencia" className="block text-sm font-semibold text-[#333] mb-1.5">Ponto de referência</label>
              <input id="referencia" value={reference} onChange={e => setReference(e.target.value)} placeholder="Ex: perto da igreja, casa azul"
                className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all" />
            </div>
          </div>
          {problem('numero')}
          <div>
            <label htmlFor="bairro" className="block text-sm font-semibold text-[#333] mb-1.5">Bairro *</label>
            <NeighborhoodField value={neighborhood} onChange={setNeighborhood} required
              className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm bg-white outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all" />
            {problem('bairro')}
          </div>

          {!pickedLabel && user && (
            <div>
              <p className="text-sm font-semibold text-[#333] mb-1.5">Salvar este endereço como</p>
              <div className="flex flex-wrap gap-2">
                {['Casa', 'Trabalho'].map(l => (
                  <button type="button" key={l} onClick={() => setSaveAs(saveAs === l ? '' : l)}
                    className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold ${saveAs === l ? 'border-[#d90b12] bg-[#fff1f1] text-[#d90b12]' : 'border-gray-200 text-[#555]'}`}>
                    {l === 'Casa' ? <Home size={14} /> : <Briefcase size={14} />} {l}
                  </button>
                ))}
                <input value={['Casa', 'Trabalho'].includes(saveAs) ? '' : saveAs} onChange={e => setSaveAs(e.target.value.slice(0, 20))}
                  placeholder="Outro nome" className="w-28 border border-gray-200 rounded-full px-3 py-1.5 text-sm outline-none focus:border-[#d90b12]" />
              </div>
            </div>
          )}

          {askGuest && (
            <div className="rounded-2xl bg-[#f7f5f0] p-4 space-y-3">
              <div>
                <p className="font-bold text-[#1a1a1a]">Quem vai receber?</p>
                <p className="text-sm text-[#666]">Não precisa criar conta nem senha.</p>
              </div>
              <div>
                <label htmlFor="guest-name" className="block text-sm font-semibold text-[#333] mb-1.5">Seu nome *</label>
                <input id="guest-name" autoComplete="name" value={name} onChange={e => setName(e.target.value.slice(0, 80))} placeholder="Nome e sobrenome" className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all bg-white" />
                {problem('guest-name')}
              </div>
              <div>
                <label htmlFor="client-phone" className="block text-sm font-semibold text-[#333] mb-1.5">Seu WhatsApp *</label>
                <input id="client-phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={e => setPhone(maskPhone(e.target.value))} placeholder="(87) 99999-9999" className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all bg-white" />
                {problem('client-phone')}
                <p className="text-xs text-[#666] mt-1">A loja usa para falar com você sobre o pedido.</p>
              </div>
              {!user && (
                <p className="text-sm text-[#555]">Já tem conta? <button type="button" onClick={() => goLogin('/login')} className="font-bold text-[#d90b12] underline">Entrar</button></p>
              )}
            </div>
          )}
          {guest && !askGuest && (
            <div className="rounded-2xl bg-[#f7f5f0] px-4 py-3 flex items-center justify-between gap-3 text-sm">
              <p className="min-w-0 text-[#333]"><b className="block truncate text-[#1a1a1a]">{user!.name}</b>{user!.phone}</p>
              <button type="button" onClick={changeGuest} className="min-h-11 px-2 font-bold text-[#d90b12] underline shrink-0">Trocar</button>
            </div>
          )}

          {askPhone && !askGuest && (
            <div>
              <label htmlFor="client-phone" className="block text-sm font-semibold text-[#333] mb-1.5">Seu WhatsApp</label>
              <input id="client-phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={e => setPhone(maskPhone(e.target.value))}
                placeholder="(87) 99999-9999"
                className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all"
              />
              {problem('client-phone')}
              <p className="text-xs text-[#888] mt-1">A loja usa para falar com você sobre o pedido. Fica salvo na sua conta.</p>
            </div>
          )}

          {/* Observações */}
          <div>
            <label className="block text-sm font-semibold text-[#333] mb-1.5">Observações (opcional)</label>
            <input value={notes} onChange={e => setNotes(e.target.value)}
              placeholder="Ex: sem cebola, ponto da carne..."
              className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all"
            />
          </div>

          {/* Forma de pagamento */}
          <div>
            <label className="block text-sm font-semibold text-[#333] mb-3">Forma de pagamento</label>
            <div className="space-y-2">
              {[...PAYMENT_OPTIONS, ...(acceptsCash ? [CASH_OPTION] : []), ...(acceptsCardDelivery ? [CARD_DELIVERY_OPTION] : [])].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPaymentMethod(opt.id)}
                  className={`w-full flex items-center gap-3 p-4 rounded-xl border-2 transition-all text-left ${
                    paymentMethod === opt.id
                      ? 'border-[#d90b12] bg-[#fff3cc] glow-brand'
                      : 'border-gray-200 hover:border-[#f2cf73] bg-white'
                  }`}
                >
                  <span className={paymentMethod === opt.id ? 'text-[#d90b12]' : 'text-[#aaa]'}>
                    {opt.icon}
                  </span>
                  <div className="flex-1">
                    <p className={`font-semibold text-sm ${paymentMethod === opt.id ? 'text-[#d90b12]' : 'text-[#333]'}`}>
                      {opt.label}
                    </p>
                    <p className="text-xs text-[#888]">{opt.desc}</p>
                  </div>
                  <div className={`w-4 h-4 rounded-full border-2 shrink-0 ${
                    paymentMethod === opt.id ? 'border-[#d90b12] bg-[#d90b12]' : 'border-gray-300'
                  }`} />
                </button>
              ))}
            </div>
            {paymentMethod === 'cash' && (
              <div className="mt-3 rounded-xl bg-[#f7f5f0] p-4">
                <ChangeField total={finalTotal} value={change} onChange={setChange} />
                {problem('change-for')}
              </div>
            )}
          </div>

          {!user && guestOk === false && (
            <p className="text-sm text-[#555] text-center">
              Para terminar, <button type="button" onClick={() => goLogin('/login')} className="font-bold text-[#d90b12] underline">entre</button> ou{' '}
              <button type="button" onClick={() => goLogin('/register')} className="font-bold text-[#d90b12] underline">crie sua conta</button>. Seu carrinho e seu endereço ficam guardados.
            </p>
          )}
          {bad?.field === 'enviar' && <p role="alert" className="rounded-xl bg-[#fff1f1] border border-[#f3c6c6] px-4 py-3 text-sm font-semibold text-[#8f0a0f]">{bad.text}</p>}

          <Button type="submit" fullWidth loading={loading} size="lg" className="!rounded-full">
            {loading ? 'Processando...' : `${payLater(paymentMethod) ? 'Fazer pedido' : 'Continuar para pagamento'} · ${formatPrice(finalTotal)}`}
          </Button>

          <p className="text-center text-xs text-[#aaa]">
            {paymentMethod === 'pix'
              ? 'O QR Code do Pix aparece na próxima tela, aqui mesmo no app.'
              : payLater(paymentMethod)
              ? 'O pedido vai direto para a loja. Você paga ao receber.'
              : 'Na próxima tela você digita o cartão no formulário seguro do Mercado Pago, sem sair do app.'}
          </p>
        </form>
      </div>
    </div>
  );
}
