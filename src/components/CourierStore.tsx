import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Bike, ChevronDown, ChevronUp, Clock, Loader2, MapPin, Camera, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { translateError } from '../lib/errorMessages';
import { money, useSignedUrl, type Delivery } from '../helpers/couriers';

type StoreCourierInfo = { lat: number | null; lng: number | null; courier_delivery: boolean; mp_oauth_connected: boolean };

export type CourierAccess = { access: 'off' | 'free' | 'paid'; fee: number; requested: boolean };

/** A função Entregadores está liberada para esta loja? (o admin liga/desliga por loja) */
export function useCourierAccess(restaurantId: string) {
  const [info, setInfo] = useState<CourierAccess | null>(null);
  const reload = useCallback(async () => {
    const { data, error } = await supabase.rpc('store_courier_access', { p_restaurant: restaurantId });
    if (!error) setInfo(data as CourierAccess);
    // Sem o SQL (ou sem internet) não esconde nada: quem bloqueia de verdade é o banco.
    else setInfo(cur => cur ?? { access: 'free', fee: 0, requested: false });
  }, [restaurantId]);
  useEffect(() => {
    void reload();
    const onVisible = () => { if (document.visibilityState === 'visible') void reload(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reload]);
  return { info, reload };
}

/** true = a loja pode pedir entregador. Preenchido pelo OrdersPanel. */
export const CourierAllowedContext = createContext(true);

/** Função desativada: a loja conhece e pede a ativação. */
export function CourierLockedCard({ restaurantId, info, onChanged }: { restaurantId: string; info: CourierAccess; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  async function request() {
    setBusy(true);
    const { error } = await supabase.rpc('request_courier_access', { p_restaurant: restaurantId });
    if (error) toast.error(translateError(error, 'Não foi possível enviar o pedido.'));
    else toast.success('Pedido enviado! A equipe PaPum vai responder.');
    await onChanged();
    setBusy(false);
  }
  return (
    <div className="rounded-2xl border border-[#f1e3b5] bg-[#fffaf0] mb-5 p-4">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-full bg-[#d90b12] text-white flex items-center justify-center shrink-0"><Bike size={18} /></span>
        <div className="flex-1 min-w-0">
          <p className="font-bold text-[#1a1a1a]">Entregadores PaPum</p>
          <p className="text-[13px] text-[#5c4a1a] mt-0.5">Peça um entregador direto no pedido e acompanhe no mapa.
            {info.fee > 0 && <> Custa <b>{money(info.fee)} por mês</b>, somado à mensalidade, mais a taxa de cada corrida.</>}
          </p>
        </div>
      </div>
      {info.requested ? (
        <p className="mt-3 rounded-xl bg-[#fff3cc] p-3 text-sm font-semibold text-[#7a4d00] flex items-center gap-2"><Clock size={16} /> Pedido enviado. Aguarde a resposta da equipe PaPum.</p>
      ) : (
        <button onClick={() => void request()} disabled={busy} className="mt-3 w-full min-h-11 px-3 py-2 rounded-xl bg-[#1a1a1a] text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50">
          {busy && <Loader2 size={16} className="animate-spin" />} {info.fee > 0 ? `Quero ativar por ${money(info.fee)}/mês` : 'Quero ativar'}
        </button>
      )}
    </div>
  );
}

/** Painel da loja: "Entregadores PaPum" — localização da loja e adesão à taxa no pedido. */
export function CourierStoreCard({ restaurantId }: { restaurantId: string }) {
  const [info, setInfo] = useState<StoreCourierInfo | null>(null);
  const [quote, setQuote] = useState<{ total: number; client: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);

  async function load() {
    const { data, error } = await supabase.from('restaurants').select('lat, lng, courier_delivery, mp_oauth_connected').eq('id', restaurantId).maybeSingle();
    if (error) { setMissing(true); return; } // SQL dos entregadores ainda não rodado
    setInfo(data as StoreCourierInfo);
    const { data: fee } = await supabase.from('app_settings').select('key, value').in('key', ['courier_fee_total', 'courier_client_share']);
    const m = Object.fromEntries(((fee as { key: string; value: string }[]) ?? []).map(r => [r.key, Number(r.value)]));
    const total = m.courier_fee_total || 8; const share = m.courier_client_share ?? 50;
    setQuote({ total, client: Math.round(total * share) / 100 });
  }
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [restaurantId]);

  if (missing || !info) return null;
  const hasLoc = info.lat != null && info.lng != null;

  async function save(p: { lat?: number; lng?: number; enabled?: boolean }) {
    setBusy(true);
    const { error } = await supabase.rpc('store_set_courier_settings', { p_lat: p.lat ?? null, p_lng: p.lng ?? null, p_enabled: p.enabled ?? null });
    setBusy(false);
    if (error) { toast.error(translateError(error)); return false; }
    await load();
    return true;
  }

  function useMyLocation() {
    if (!('geolocation' in navigator)) { toast.error('Este aparelho não informa a localização.'); return; }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      async g => { if (await save({ lat: g.coords.latitude, lng: g.coords.longitude })) toast.success('Localização da loja salva!'); },
      () => { setBusy(false); toast.error('Permita o acesso à localização (esteja na loja ao fazer isso).'); },
      { enableHighAccuracy: true, timeout: 20000 },
    );
  }

  return (
    <div className="rounded-2xl border border-[#f1e3b5] bg-gradient-to-br from-[#fffaf0] to-[#fff4d6] mb-5 overflow-hidden">
      <button type="button" onClick={() => setOpen(o => !o)} className="w-full flex items-center gap-3 p-4 text-left">
        <span className="w-10 h-10 rounded-full bg-[#d90b12] text-white flex items-center justify-center shrink-0"><Bike size={18} /></span>
        <span className="flex-1 min-w-0">
          <span className="block font-bold text-[#1a1a1a]">Entregadores PaPum</span>
          <span className="block text-xs text-[#7a5a1a]">
            {!hasLoc ? 'Marque a localização da loja para pedir entregador' : info.courier_delivery ? 'Taxa de entrega dividida com o cliente · ativo' : 'Peça entregador direto no pedido'}
          </span>
        </span>
        {open ? <ChevronUp size={18} className="text-[#999]" /> : <ChevronDown size={18} className="text-[#999]" />}
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-3 text-sm text-[#5c4a1a]">
          <p>No pedido, toque em <b>“Pedir entregador”</b>: os entregadores disponíveis perto da loja são avisados e o primeiro que aceitar faz a entrega, com foto na retirada e na entrega. O cliente acompanha no mapa.</p>
          <div className="bg-white/80 rounded-xl p-3 flex items-center gap-3">
            <MapPin size={18} className={hasLoc ? 'text-[#2e9e4f]' : 'text-[#d90b12]'} />
            <span className="flex-1 text-[13px]">{hasLoc ? 'Localização da loja marcada.' : 'Esteja na loja e marque a localização.'}</span>
            <button onClick={useMyLocation} disabled={busy} className="h-9 px-3 rounded-lg bg-[#1a1a1a] text-white text-[12px] font-bold disabled:opacity-50 flex items-center gap-1">
              {busy && <Loader2 size={13} className="animate-spin" />}{hasLoc ? 'Atualizar' : 'Usar minha localização'}
            </button>
          </div>
          {quote && (
            <label className={`bg-white/80 rounded-xl p-3 flex items-start gap-3 ${info.mp_oauth_connected ? '' : 'opacity-60'}`}>
              <input type="checkbox" className="mt-0.5 w-5 h-5 accent-[#d90b12]" checked={info.courier_delivery} disabled={busy || !info.mp_oauth_connected}
                onChange={e => void save({ enabled: e.target.checked }).then(ok => ok && toast.success(e.target.checked ? 'Taxa de entrega ativada nos novos pedidos.' : 'Taxa de entrega desativada.'))} />
              <span className="text-[13px]">
                <b>Dividir a taxa com o cliente</b> (recomendado). A corrida custa <b>{money(quote.total)}</b>: o cliente paga <b>{money(quote.client)}</b> no pedido e a loja <b>{money(quote.total - quote.client)}</b>, descontados automaticamente no pagamento (Mercado Pago).
                {info.courier_delivery ? ' Se você mesmo entregar, a taxa volta como crédito na mensalidade.' : ` Desligado: a corrida inteira (${money(quote.total)}) entra na sua mensalidade quando você usar entregador.`}
                {!info.mp_oauth_connected && <span className="block mt-1 text-[#b4432d] font-semibold">Conecte o Mercado Pago (Configurações) para ativar.</span>}
              </span>
            </label>
          )}
        </div>
      )}
    </div>
  );
}

const D_LABEL: Record<Delivery['status'], string> = {
  searching: '🛵 Procurando', accepted: '🛵 A caminho da loja', picked_up: '🛵 Em rota', delivered: '🛵 Entregue', cancelled: '',
};
export function DeliveryBadge({ delivery }: { delivery?: Delivery }) {
  if (!delivery || delivery.status === 'cancelled' || delivery.status === 'delivered') return null;
  return <span className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-bold ${delivery.status === 'searching' ? 'bg-[#fff3cc] text-[#7a4d00] animate-pulse' : 'bg-[#1a1a1a] text-white'}`}>{D_LABEL[delivery.status]}</span>;
}

function Photo({ path, label }: { path: string | null; label: string }) {
  const url = useSignedUrl(path);
  const [big, setBig] = useState(false);
  if (!path) return null;
  return (
    <>
      <button type="button" onClick={() => setBig(true)} className="flex items-center gap-2 text-[12px] font-semibold text-[#1a1a1a]">
        <span className="w-12 h-12 rounded-lg bg-gray-100 overflow-hidden">{url ? <img src={url} alt={label} className="w-full h-full object-cover" /> : <Camera size={16} className="m-auto mt-3.5 text-[#aaa]" />}</span>
        {label}
      </button>
      {big && url && (
        <div className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4" onClick={() => setBig(false)}>
          <img src={url} alt={label} className="max-w-full max-h-full rounded-xl" />
          <button className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white flex items-center justify-center" aria-label="Fechar"><X size={18} /></button>
        </div>
      )}
    </>
  );
}

function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, []);
  const min = Math.max(0, Math.floor((now - new Date(since).getTime()) / 60000));
  return <>{min < 1 ? 'agora' : `há ${min} min`}</>;
}

/** Dentro do pedido: pedir/cancelar entregador e acompanhar a corrida. */
export function OrderCourierBox({ orderId, status, delivery, onChanged, card }: { orderId: string; status: string; delivery?: Delivery; onChanged: () => void; card?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [courier, setCourier] = useState<string | null>(null);
  const allowed = useContext(CourierAllowedContext);
  useEffect(() => {
    if (!delivery?.courier_id) { setCourier(null); return; }
    supabase.rpc('delivery_courier_info', { p_delivery: delivery.id }).then(({ data }) => {
      const d = data as { name?: string; vehicle?: string; plate?: string } | null;
      setCourier(d?.name ? `${d.name}${d.plate ? ` · ${d.plate}` : ''}` : null);
    });
  }, [delivery?.courier_id, delivery?.id]);

  const active = delivery && delivery.status !== 'cancelled';
  if (!active && (!allowed || !['preparing', 'ready'].includes(status))) return null;

  async function request() {
    setBusy(true);
    const { data, error } = await supabase.rpc('store_request_courier', { p_order: orderId });
    setBusy(false);
    if (error) { toast.error(translateError(error)); return; }
    const n = (data as { notified?: number })?.notified ?? 0;
    toast.success(n > 0 ? `${n} ${n === 1 ? 'entregador avisado' : 'entregadores avisados'}. O primeiro que aceitar leva.` : 'Pedido de entregador aberto. Nenhum disponível agora: avisaremos quem ficar disponível.');
    onChanged();
  }
  async function cancel() {
    if (!confirm('Cancelar o pedido de entregador?')) return;
    setBusy(true);
    const { error } = await supabase.rpc('store_cancel_courier', { p_order: orderId });
    setBusy(false);
    if (error) { toast.error(translateError(error)); return; }
    toast('Pedido de entregador cancelado.');
    onChanged();
  }

  return (
    <div className={card ? 'rounded-2xl bg-white shadow-sm p-5' : 'rounded-xl border border-[#ece7dc] bg-[#fbfaf7] p-3'}>
      <p className={`text-xs font-bold uppercase tracking-wider text-[#999] flex items-center gap-1 ${card ? 'mb-3' : 'mb-2'}`}><Bike size={13} /> Entregador PaPum</p>
      {!active ? (
        <button onClick={() => void request()} disabled={busy} className="w-full h-11 rounded-xl bg-[#1a1a1a] text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Bike size={16} />} Pedir entregador
        </button>
      ) : delivery!.status === 'searching' ? (
        <div className="flex items-center gap-3">
          <Loader2 size={18} className="animate-spin text-[#d90b12] shrink-0" />
          <p className="flex-1 text-sm text-[#444]">Procurando entregador · <Elapsed since={delivery!.requested_at} />{delivery!.notified ? ` · ${delivery!.notified} avisado${delivery!.notified > 1 ? 's' : ''}` : ''}</p>
          <button onClick={() => void cancel()} disabled={busy} className="text-xs font-bold text-red-500">Cancelar</button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <span className="w-12 h-12 rounded-full bg-[#d90b12] text-white flex items-center justify-center shrink-0"><Bike size={20} /></span>
            <span className="min-w-0">
              <span className="block font-bold text-[16px] text-[#1a1a1a] truncate">{courier ?? 'Entregador'}</span>
              <span className={`block text-[13px] font-semibold ${delivery!.status === 'delivered' ? 'text-[#1b7a3a]' : 'text-[#1d5fd1]'}`}>
                {delivery!.status === 'accepted' ? 'A caminho da loja' : delivery!.status === 'picked_up' ? 'Retirou · levando ao cliente' : 'Entregou o pedido'}
              </span>
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {delivery!.pickup_photo ? <Photo path={delivery!.pickup_photo} label="Retirada" /> : <span className="h-14 rounded-xl bg-[#f5f3ef] text-[12px] text-[#aaa] flex items-center justify-center gap-1"><Camera size={14} /> Foto retirada</span>}
            {delivery!.dropoff_photo ? <Photo path={delivery!.dropoff_photo} label="Entrega" /> : <span className="h-14 rounded-xl bg-[#f5f3ef] text-[12px] text-[#aaa] flex items-center justify-center gap-1"><Camera size={14} /> Foto entrega</span>}
          </div>
          {delivery!.status === 'accepted' && <button onClick={() => void cancel()} disabled={busy} className="text-xs font-bold text-red-500">Cancelar entregador</button>}
        </div>
      )}
    </div>
  );
}
