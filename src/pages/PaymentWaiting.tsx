import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { ArrowLeft, Loader2, AlertTriangle, CreditCard, Smartphone, Clock } from 'lucide-react';
import { toast } from 'sonner';
import { useOrderTracking } from '../helpers/useOrders';
import { useAuth } from '../helpers/useAuth';
import { supabase, invokeFunction } from '../lib/supabase';
import { PixPayment, type PixData } from '../components/PixPayment';
import { CardPaymentForm, type CardFormData } from '../components/CardPaymentForm';
import { cardResultMessage } from '../helpers/cardPayment';
import { getMpDeviceId, loadMpDevice } from '../helpers/mpDevice';
import { trackReason } from '../helpers/track';
import { logError } from '../lib/errorLog';

type Mode = 'pix' | 'card';

function formatPrice(p: number) { return `R$ ${Number(p).toFixed(2).replace('.', ',')}`; }

/** Tela de pagamento do pedido, dentro do app: Pix (QR Code) ou cartão. */
export function PaymentWaiting() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const { order, isLoading, notFound } = useOrderTracking(id ?? null);

  const [modeChoice, setModeChoice] = useState<Mode | null>(null);

  // ── Pix ──
  // O carrinho já manda o Pix gerado; se a tela for reaberta, buscamos de novo
  // (a função devolve o mesmo código enquanto ele vale).
  const [pix, setPix] = useState<PixData | null>((location.state as { pix?: PixData } | null)?.pix ?? null);
  const [pixError, setPixError] = useState<string | null>(null);
  const [renewing, setRenewing] = useState(false);
  const requested = useRef(false);

  // ── Cartão ──
  const [publicKey, setPublicKey] = useState<string | null | undefined>(undefined);
  const [cardMessage, setCardMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const [brickKey, setBrickKey] = useState(0);

  const orderMethod = order?.payment_method;
  const mode: Mode = modeChoice ?? (orderMethod === 'credit_card' || orderMethod === 'debit_card' ? 'card' : 'pix');
  // Só crédito: no Brasil a maioria dos cartões é múltipla e o MP os trata
  // como crédito; o débito online do MP recusa esses cartões.
  const cardMethod = 'credit_card' as const;
  const awaiting = order?.status === 'awaiting_payment';

  useEffect(() => { loadMpDevice(); }, []);

  const loadPix = useCallback(async (renew: boolean) => {
    if (!id) return;
    const { data, error } = await invokeFunction('create-payment', {
      body: { orderId: id, paymentMethod: 'pix', renew, deviceId: getMpDeviceId() },
    });
    if (error || data?.error || !data?.pix) {
      const text = data?.error ?? 'Não foi possível gerar o Pix agora.';
      setPixError(text);
      trackReason('pix_falhou', text);
      logError('erro', text, error?.message);
      return;
    }
    setPixError(null);
    setPix(data.pix);
  }, [id]);

  useEffect(() => {
    if (mode !== 'pix' || pix || requested.current || !awaiting) return;
    requested.current = true;
    void loadPix(false);
  }, [mode, pix, awaiting, loadPix]);

  // Public Key do estabelecimento (pública) para o formulário de cartão.
  const restaurantId = order?.restaurant_id;
  useEffect(() => {
    if (mode !== 'card' || !restaurantId || publicKey !== undefined) return;
    supabase.from('restaurants').select('mp_public_key').eq('id', restaurantId).maybeSingle()
      .then(({ data }) => setPublicKey((data as { mp_public_key?: string | null } | null)?.mp_public_key?.trim() || null));
  }, [mode, restaurantId, publicKey]);

  // Pagamento confirmado (status sai de "awaiting_payment") → acompanhamento.
  useEffect(() => {
    if (order && order.status !== 'awaiting_payment') {
      navigate(`/pedido/${order.id}`, { replace: true });
    }
  }, [order, navigate]);

  const renew = async () => {
    setRenewing(true);
    await loadPix(true);
    setRenewing(false);
  };

  const handleCard = useCallback(async (data: CardFormData) => {
    setCardMessage(null);
    const { data: res, error } = await invokeFunction('create-payment', {
      body: { orderId: id, paymentMethod: cardMethod, card: data, deviceId: getMpDeviceId() },
    });
    if (error || res?.error || !res?.card) {
      const text = res?.error ?? 'Não foi possível processar o pagamento. Tente de novo.';
      setCardMessage({ tone: 'error', text });
      trackReason('cartao_erro', text);
      logError('erro', text, error?.message);
      setBrickKey(k => k + 1);
      return;
    }
    const r = res.card as { status: string; statusDetail: string };
    if (r.status === 'approved') {
      toast.success('Pagamento aprovado! Pedido enviado ao estabelecimento.');
      navigate(`/pedido/${id}`, { replace: true });
      return;
    }
    if (r.status === 'in_process' || r.status === 'pending') {
      setCardMessage({ tone: 'info', text: cardResultMessage(r) });
      return;
    }
    setCardMessage({ tone: 'error', text: cardResultMessage(r) });
    trackReason('cartao_recusado', cardResultMessage(r));
    setBrickKey(k => k + 1); // novo formulário para outra tentativa
  }, [id, cardMethod, navigate]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#f7f5f0] flex items-center justify-center">
        <div className="animate-pulse text-[#aaa] text-sm">Carregando...</div>
      </div>
    );
  }

  if (notFound || !order) {
    return (
      <div className="min-h-screen bg-[#f7f5f0] flex flex-col items-center justify-center gap-4 px-4">
        <h2 className="text-xl font-bold text-[#333]">Pedido não encontrado</h2>
        <Link to="/restaurantes" className="text-[#d90b12] font-semibold hover:underline">Voltar aos estabelecimentos</Link>
      </div>
    );
  }

  // Em análise: logo após pagar, ou ao reabrir a tela com o cartão ainda em revisão.
  const paymentStatus = order.payment_status;
  const reviewing = mode === 'card' && (paymentStatus === 'in_process' || paymentStatus === 'pending_review');
  const rejectedAfterReview = cardMessage?.tone === 'info' && paymentStatus === 'rejected';
  const analysing = !rejectedAfterReview && (cardMessage?.tone === 'info' || (reviewing && !cardMessage));
  const errorText = rejectedAfterReview || (mode === 'card' && !cardMessage && paymentStatus === 'rejected')
    ? 'O pagamento com cartão foi recusado pelo Mercado Pago. Tente outro cartão ou pague com Pix.'
    : cardMessage?.tone === 'error' ? cardMessage.text : null;

  return (
    <div className="min-h-screen bg-[#f7f5f0]">
      <header className="bg-white border-b border-gray-100">
        <div className="max-w-md mx-auto px-4 h-14 flex items-center gap-3">
          <Link to="/restaurantes" aria-label="Voltar" className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-[#4a4a4a] hover:bg-[#fff7dc]">
            <ArrowLeft size={20} />
          </Link>
          <span className="font-bold text-[#1a1a1a]">Pagamento</span>
        </div>
      </header>

      <main className="max-w-md mx-auto px-4 py-6 flex flex-col gap-4">
        {/* Pix ou cartão */}
        {!analysing && (
          <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-white shadow-[0_1px_6px_rgba(40,20,10,0.06)]">
            {([['pix', 'Pix', Smartphone], ['card', 'Cartão', CreditCard]] as const).map(([m, label, Icon]) => (
              <button key={m} onClick={() => { setModeChoice(m); setCardMessage(null); }}
                className={`h-11 rounded-xl text-sm font-bold flex items-center justify-center gap-2 ${mode === m ? 'bg-[#d90b12] text-white' : 'text-[#4a4a4a] hover:bg-[#fff7dc]'}`}>
                <Icon size={16} /> {label}
              </button>
            ))}
          </div>
        )}

        {mode === 'pix' ? (
          pix ? (
            <PixPayment
              pix={pix}
              title={`Pedido #${order.order_number}`}
              subtitle={order.restaurant_name}
              onRenew={renew}
              renewing={renewing}
            />
          ) : pixError ? (
            <div className="bg-white rounded-3xl p-6 text-center flex flex-col items-center gap-3 shadow-[0_2px_16px_rgba(40,20,10,0.08)]">
              <AlertTriangle size={28} className="text-orange-500" />
              <p className="text-sm text-[#4a4a4a]">{pixError}</p>
              <button onClick={() => { setPixError(null); void loadPix(false); }}
                className="h-11 px-5 rounded-full bg-[#d90b12] text-white text-sm font-bold">
                Tentar de novo
              </button>
            </div>
          ) : (
            <div className="bg-white rounded-3xl p-10 flex flex-col items-center gap-3 text-sm text-[#7a7a7a] shadow-[0_2px_16px_rgba(40,20,10,0.08)]">
              <Loader2 size={24} className="animate-spin text-[#e8590c]" />
              Gerando código Pix...
            </div>
          )
        ) : (
          <div className="bg-white rounded-3xl shadow-[0_2px_16px_rgba(40,20,10,0.08)] overflow-hidden animate-scale-in">
            <div className="px-5 pt-5 pb-4 text-center border-b border-[#eeebe4]">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#e8590c]">Pedido #{order.order_number}</p>
              <p className="mt-1 text-3xl font-black text-[#5c0306] tabular-nums">{formatPrice(order.total)}</p>
              {order.restaurant_name && <p className="mt-0.5 text-sm text-[#7a7a7a]">{order.restaurant_name}</p>}
            </div>

            <div className="p-4 flex flex-col gap-4">
              {analysing ? (
                <div className="py-6 flex flex-col items-center text-center gap-3">
                  <div className="w-14 h-14 rounded-full bg-yellow-50 flex items-center justify-center">
                    <Clock size={26} className="text-yellow-500" />
                  </div>
                  <p className="text-sm text-[#4a4a4a] px-2">{cardMessage?.text ?? 'Pagamento em análise pelo Mercado Pago. Avisaremos assim que for aprovado.'}</p>
                  <p className="text-xs text-[#8a8a8a]">Pode sair desta tela: o pedido segue sozinho quando for aprovado.</p>
                </div>
              ) : (
                <>
                  <p className="text-xs text-center text-[#7a7a7a]">
                    Cartão de crédito. As opções de parcelamento aparecem depois que você digita o número do cartão.
                  </p>

                  {errorText && (
                    <div className="rounded-xl bg-red-50 text-red-700 text-sm px-4 py-3 flex gap-2">
                      <AlertTriangle size={16} className="shrink-0 mt-0.5" /> {errorText}
                    </div>
                  )}

                  {publicKey === undefined ? (
                    <div className="py-10 flex justify-center"><Loader2 size={22} className="animate-spin text-[#e8590c]" /></div>
                  ) : publicKey === null ? (
                    <div className="py-6 text-center text-sm text-[#4a4a4a] flex flex-col items-center gap-3">
                      <AlertTriangle size={24} className="text-orange-500" />
                      Este estabelecimento ainda não ativou o pagamento com cartão no app.
                      <button onClick={() => setModeChoice('pix')} className="h-11 px-5 rounded-full bg-[#d90b12] text-white text-sm font-bold">
                        Pagar com Pix
                      </button>
                    </div>
                  ) : (
                    <CardPaymentForm
                      key={`${cardMethod}-${brickKey}`}
                      publicKey={publicKey}
                      amount={Number(order.total)}
                      email={user?.email}
                      method={cardMethod}
                      maxInstallments={12}
                      onSubmit={handleCard}
                    />
                  )}
                </>
              )}
            </div>
          </div>
        )}

        <p className="text-xs text-center text-[#8a8a8a] px-4">
          O pedido só é enviado ao estabelecimento depois que o pagamento for confirmado.
        </p>
      </main>
    </div>
  );
}
