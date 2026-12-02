import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Zap, ShieldCheck, Clock, CheckCircle2, AlertTriangle, XCircle, CreditCard, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { supabase, invokeFunction } from '../lib/supabase';
import { useAuth } from '../helpers/useAuth';
import { useMyRestaurant } from '../helpers/useRestaurants';
import { useMonthlyFee } from '../helpers/useRestaurants';
import { pctLabel, useCommissionPercent } from '../components/MercadoPagoConnect';
import { Button } from '../components/Button';
import { PixPayment, type PixData } from '../components/PixPayment';
import { CardPaymentForm, type CardFormData } from '../components/CardPaymentForm';
import { cardResultMessage } from '../helpers/cardPayment';
import { getMpDeviceId, loadMpDevice } from '../helpers/mpDevice';

type PaymentMethod = 'pix' | 'credit_card';

const PAYMENT_OPTIONS: { id: PaymentMethod; label: string; desc: string; icon: React.ReactNode }[] = [
  { id: 'pix',         label: 'PIX',            desc: 'Aprovação imediata',        icon: <Smartphone size={18} /> },
  { id: 'credit_card', label: 'Cartão de crédito', desc: 'À vista',               icon: <CreditCard size={18} /> },
];

function daysLeft(d: string | null) {
  if (!d) return null;
  return Math.ceil((new Date(d).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}
function formatDate(d: string | null) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
}

export function SubscriptionPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { restaurant } = useMyRestaurant(user?.id ?? null);
  const { fee } = useMonthlyFee();
  // Taxas pendentes (ex.: pedido não aceito a tempo) — entram na próxima mensalidade.
  const [charges, setCharges] = useState<{ id: string; amount: number; reason: string; created_at: string }[]>([]);
  useEffect(() => {
    if (!restaurant) return;
    void supabase.from('store_charges').select('id, amount, reason, created_at')
      .eq('restaurant_id', restaurant.id).eq('status', 'pending').order('created_at')
      .then(({ data, error }) => { if (!error) setCharges((data ?? []).map(c => ({ ...c, amount: Number(c.amount) }))); });
  }, [restaurant]);
  const pendingFees = charges.reduce((t, c) => t + c.amount, 0);
  const commissionPct = useCommissionPercent();
  const [method, setMethod] = useState<PaymentMethod>('pix');
  const [loading, setLoading] = useState(false);
  const [pix, setPix] = useState<PixData | null>(null);
  // Cartão dentro do app (Public Key do admin vem de app_settings).
  const [cardOpen, setCardOpen] = useState(false);
  const [adminPublicKey, setAdminPublicKey] = useState<string | null | undefined>(undefined);
  const [cardMessage, setCardMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const [brickKey, setBrickKey] = useState(0);

  useEffect(() => { loadMpDevice(); }, []);

  useEffect(() => {
    if (!cardOpen || adminPublicKey !== undefined) return;
    supabase.from('app_settings').select('value').eq('key', 'admin_mp_public_key').maybeSingle()
      .then(({ data }) => setAdminPublicKey(data?.value?.trim() || null));
  }, [cardOpen, adminPublicKey]);

  const handleCard = useCallback(async (card: CardFormData) => {
    if (!restaurant) return;
    setCardMessage(null);
    const { data, error } = await invokeFunction('create-subscription-payment', {
      body: { restaurantId: restaurant.id, paymentMethod: method, card, deviceId: getMpDeviceId() },
    });
    if (error || data?.error || !data?.card) {
      setCardMessage({ tone: 'error', text: data?.error ?? 'Não foi possível processar o pagamento. Tente de novo.' });
      setBrickKey(k => k + 1);
      return;
    }
    const r = data.card as { status: string; statusDetail: string };
    if (r.status === 'approved') {
      navigate(`/assinatura-status?result=sucesso&rid=${restaurant.id}`, { replace: true });
      return;
    }
    if (r.status === 'in_process' || r.status === 'pending') {
      setCardMessage({ tone: 'info', text: cardResultMessage(r) });
      return;
    }
    setCardMessage({ tone: 'error', text: cardResultMessage(r) });
    setBrickKey(k => k + 1);
  }, [restaurant, method, navigate]);

  // Pix na tela: confere a cada 4s se o webhook já renovou a assinatura.
  useEffect(() => {
    if (!pix || !restaurant) return;
    const t = setInterval(async () => {
      const { data } = await supabase
        .from('restaurants')
        .select('last_subscription_payment_id')
        .eq('id', restaurant.id)
        .maybeSingle();
      if (data?.last_subscription_payment_id === pix.paymentId) {
        clearInterval(t);
        navigate(`/assinatura-status?result=sucesso&rid=${restaurant.id}`, { replace: true });
      }
    }, 4000);
    return () => clearInterval(t);
  }, [pix, restaurant, navigate]);

  const status = restaurant?.subscription_status ?? 'trial';
  const isTrial = status === 'trial';
  const refDate = isTrial ? restaurant?.trial_ends_at : restaurant?.subscription_active_until;
  const remaining = daysLeft(refDate ?? null);
  const expired = remaining !== null && remaining < 0;
  const suspended = status === 'suspended';

  const statusInfo = suspended
    ? { icon: <XCircle size={24} className="text-red-500" />, label: 'Conta suspensa', color: 'text-red-500', bg: 'bg-red-50', border: 'border-red-100', desc: 'Seu acesso está bloqueado. Renove a mensalidade para reativar sua loja.' }
    : expired
    ? { icon: <AlertTriangle size={24} className="text-orange-500" />, label: 'Acesso vencido', color: 'text-orange-500', bg: 'bg-orange-50', border: 'border-orange-100', desc: 'Seu período expirou. Renove para manter sua loja ativa.' }
    : isTrial
    ? { icon: <Clock size={24} className="text-blue-500" />, label: 'Período de teste', color: 'text-blue-500', bg: 'bg-blue-50', border: 'border-blue-100', desc: `Você tem ${remaining ?? 0} dia${remaining === 1 ? '' : 's'} grátis restante${remaining === 1 ? '' : 's'}.` }
    : remaining !== null && remaining <= 10
    ? { icon: <AlertTriangle size={24} className="text-yellow-500" />, label: 'Vencimento próximo', color: 'text-yellow-600', bg: 'bg-yellow-50', border: 'border-yellow-100', desc: `Seu acesso vence em ${remaining} dia${remaining === 1 ? '' : 's'}. Renove para não perder continuidade.` }
    : { icon: <CheckCircle2 size={24} className="text-[#1b7a3a]" />, label: 'Assinatura ativa', color: 'text-[#1b7a3a]', bg: 'bg-[#e6f6ea]', border: 'border-[#bfe5c9]', desc: 'Sua loja está ativa e visível para todos os clientes.' };

  const handlePay = async () => {
    if (!restaurant || !user) return;
    if (method !== 'pix') {
      setCardMessage(null);
      setCardOpen(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await invokeFunction('create-subscription-payment', {
        body: {
          restaurantId: restaurant.id,
          deviceId: getMpDeviceId(),
          restaurantName: restaurant.name,
          payerEmail: user.email,
          payerName: user.name,
          paymentMethod: method,
        },
      });

      if (error) throw new Error(error.message);
      if (data?.error) throw new Error(data.error);
      if (!data?.pix) throw new Error('Não foi possível gerar o Pix');
      setPix(data.pix);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      toast.error(err.message || 'Erro ao iniciar pagamento');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f7f5f0]">
      <header className="bg-white border-b border-gray-100 sticky top-0 z-10">
        <div className="max-w-2xl mx-auto safe-px py-4 flex items-center gap-3">
          <Link to="/meu-restaurante" className="text-[#555] hover:text-[#1a1a1a]">
            <ArrowLeft size={22} />
          </Link>
          <span className="font-bold text-[#1a1a1a] flex items-center gap-2">
            <Zap size={18} className="text-[#e8590c]" /> Minha assinatura
          </span>
        </div>
      </header>

      <main className="max-w-2xl mx-auto safe-px py-6 space-y-4">
        {pix && (
          <div className="space-y-3">
            <PixPayment
              pix={pix}
              title="Mensalidade — 30 dias"
              subtitle={restaurant?.name}
              onRenew={handlePay}
              renewing={loading}
            />
            <button onClick={() => setPix(null)} className="w-full h-10 text-sm font-semibold text-[#d90b12]">
              Escolher outra forma de pagamento
            </button>
          </div>
        )}

        {cardOpen && (
          <div className="space-y-3">
            <div className="bg-white rounded-3xl shadow-[0_2px_16px_rgba(40,20,10,0.08)] overflow-hidden animate-scale-in">
              <div className="px-5 pt-5 pb-4 text-center border-b border-[#eeebe4]">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#e8590c]">Mensalidade — 30 dias</p>
                <p className="mt-1 text-3xl font-black text-[#5c0306] tabular-nums">R$ {Number(fee).toFixed(2).replace('.', ',')}</p>
                <p className="mt-0.5 text-sm text-[#7a7a7a]">Cartão de crédito</p>
              </div>
              <div className="p-4 flex flex-col gap-4">
                {cardMessage && (
                  <div className={`rounded-xl text-sm px-4 py-3 flex gap-2 ${cardMessage.tone === 'error' ? 'bg-red-50 text-red-700' : 'bg-yellow-50 text-yellow-800'}`}>
                    <AlertTriangle size={16} className="shrink-0 mt-0.5" /> {cardMessage.text}
                  </div>
                )}
                {cardMessage?.tone === 'info' ? null : adminPublicKey === undefined ? (
                  <div className="py-10 text-center text-sm text-[#7a7a7a]">Carregando...</div>
                ) : adminPublicKey === null ? (
                  <p className="py-6 text-center text-sm text-[#4a4a4a]">
                    O pagamento com cartão ainda não foi ativado pelo administrador. Use o Pix.
                  </p>
                ) : (
                  <CardPaymentForm
                    key={`${method}-${brickKey}`}
                    publicKey={adminPublicKey}
                    amount={Number(fee)}
                    email={user?.email}
                    method="credit_card"
                    maxInstallments={1}
                    onSubmit={handleCard}
                  />
                )}
              </div>
            </div>
            <button onClick={() => { setCardOpen(false); setCardMessage(null); }} className="w-full h-10 text-sm font-semibold text-[#d90b12]">
              Escolher outra forma de pagamento
            </button>
          </div>
        )}

        {!pix && !cardOpen && (<>

        {/* Status atual */}
        <div className={`rounded-2xl border p-5 ${statusInfo.bg} ${statusInfo.border} animate-fade-in-up`}>
          <div className="flex items-center gap-3 mb-2">
            {statusInfo.icon}
            <h2 className={`font-black text-lg ${statusInfo.color}`}>{statusInfo.label}</h2>
          </div>
          <p className="text-sm text-[#555] leading-relaxed">{statusInfo.desc}</p>
        </div>

        {/* Detalhes */}
        <div className="bg-white rounded-2xl shadow-sm p-5 space-y-4 animate-fade-in-up">
          <h3 className="font-bold text-[#1a1a1a] flex items-center gap-2">
            <ShieldCheck size={16} className="text-[#e8590c]" /> Detalhes da assinatura
          </h3>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between items-center py-2.5 border-b border-gray-50">
              <span className="text-[#777]">Estabelecimento</span>
              <span className="font-semibold text-[#1a1a1a]">{restaurant?.name ?? '—'}</span>
            </div>
            <div className="flex justify-between items-center py-2.5 border-b border-gray-50">
              <span className="text-[#777]">Plano</span>
              <span className="font-semibold text-[#1a1a1a]">Mensal — Pá Pum</span>
            </div>
            <div className="flex justify-between items-center py-2.5 border-b border-gray-50">
              <span className="text-[#777]">Valor da mensalidade</span>
              <span className="font-black text-[#d90b12] text-base">R$ {Number(fee).toFixed(2).replace('.', ',')}</span>
            </div>
            {charges.length > 0 && (
              <div className="py-2.5 border-b border-gray-50">
                <div className="flex justify-between items-center">
                  <span className="text-[#777]">{pendingFees >= 0 ? 'Taxas pendentes' : 'Créditos (cupom)'}</span>
                  <span className={`font-bold ${pendingFees >= 0 ? 'text-[#b4432d]' : 'text-[#1b7a3a]'}`}>{pendingFees >= 0 ? '+' : '−'} R$ {Math.abs(pendingFees).toFixed(2).replace('.', ',')}</span>
                </div>
                <ul className="mt-1.5 space-y-0.5">
                  {charges.map(c => (
                    <li key={c.id} className="text-[11px] text-[#888] flex justify-between gap-3">
                      <span className="truncate">{new Date(c.created_at).toLocaleDateString('pt-BR')} · {c.reason}</span>
                      <span className={`shrink-0 ${c.amount < 0 ? 'text-[#1b7a3a]' : ''}`}>{c.amount < 0 ? '− ' : ''}R$ {Math.abs(c.amount).toFixed(2).replace('.', ',')}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-[11px] text-[#888] mt-1.5">Entram no próximo pagamento: total <b>R$ {Math.max(1, Number(fee) + pendingFees).toFixed(2).replace('.', ',')}</b>.</p>
              </div>
            )}
            <div className="flex justify-between items-center gap-3 py-2.5 border-b border-gray-50">
              <span className="text-[#777]">Comissão por pedido pago pelo app</span>
              <span className="font-semibold text-[#1a1a1a] text-right">{pctLabel(commissionPct)} <span className="block text-[11px] font-normal text-[#6b6b6b]">separada pelo Mercado Pago</span></span>
            </div>
            <div className="flex justify-between items-center py-2.5 border-b border-gray-50">
              <span className="text-[#777]">{isTrial ? 'Teste grátis até' : 'Acesso válido até'}</span>
              <span className={`font-semibold ${expired || suspended ? 'text-red-500' : 'text-[#1a1a1a]'}`}>{formatDate(refDate ?? null)}</span>
            </div>
            {remaining !== null && !expired && !suspended && (
              <div className="flex justify-between items-center py-2.5">
                <span className="text-[#777]">Dias restantes</span>
                <span className={`font-bold ${remaining <= 10 ? 'text-yellow-600' : 'text-[#d90b12]'}`}>{remaining} dia{remaining === 1 ? '' : 's'}</span>
              </div>
            )}
          </div>
        </div>

        {/* O que está incluso */}
        <div className="bg-white rounded-2xl shadow-sm p-5 animate-fade-in-up">
          <h3 className="font-bold text-[#1a1a1a] mb-3 text-sm">O que está incluso</h3>
          {[
            'Loja visível para todos os clientes da sua cidade',
            'Cardápio digital ilimitado com fotos e categorias',
            'Recebimento de pedidos em tempo real',
            'Pagamentos online via Pix e cartão de crédito',
            'Sistema de promoções e combos',
            'Suporte via WhatsApp',
          ].map((item, i) => (
            <div key={i} className="flex items-start gap-2 py-1.5">
              <CheckCircle2 size={14} className="text-[#e8590c] mt-0.5 shrink-0" />
              <span className="text-sm text-[#555]">{item}</span>
            </div>
          ))}
        </div>

        {/* Renovar */}
        <div className="bg-white rounded-2xl shadow-sm p-5 space-y-4 animate-fade-in-up">
          <h3 className="font-bold text-[#1a1a1a]">Renovar por 30 dias</h3>
          <p className="text-sm text-[#777]">Escolha a forma de pagamento. O pagamento é feito aqui mesmo, sem sair do app:</p>

          <div className="space-y-2">
            {PAYMENT_OPTIONS.map(opt => (
              <button
                key={opt.id}
                onClick={() => setMethod(opt.id)}
                className={`w-full flex items-center gap-3 p-3.5 rounded-xl border-2 transition-all ${method === opt.id ? 'border-[#d90b12] bg-[#fff8e1]' : 'border-gray-100 hover:border-gray-200'}`}
              >
                <span className={`${method === opt.id ? 'text-[#d90b12]' : 'text-[#aaa]'}`}>{opt.icon}</span>
                <div className="text-left">
                  <p className={`font-semibold text-sm ${method === opt.id ? 'text-[#d90b12]' : 'text-[#333]'}`}>{opt.label}</p>
                  <p className="text-xs text-[#aaa]">{opt.desc}</p>
                </div>
                <div className={`ml-auto w-4 h-4 rounded-full border-2 flex items-center justify-center ${method === opt.id ? 'border-[#d90b12] bg-[#d90b12]' : 'border-gray-300'}`}>
                  {method === opt.id && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                </div>
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between pt-1">
            <div>
              <p className="text-xs text-[#aaa]">Total a pagar</p>
              <p className="text-2xl font-black text-[#d90b12]">R$ {Number(fee).toFixed(2).replace('.', ',')}</p>
            </div>
            <Button onClick={handlePay} loading={loading} size="lg">
              Pagar agora →
            </Button>
          </div>

          <p className="text-[11px] text-[#bbb] text-center">
            Pagamento seguro via Mercado Pago. Após confirmação, seu acesso é renovado automaticamente por 30 dias.
          </p>
        </div>
        </>)}
      </main>
    </div>
  );
}
