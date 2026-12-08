import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { compressImage } from '../components/ImageUpload';

export type CourierStatus = 'pending' | 'approved' | 'rejected' | 'blocked';
export type DeliveryStatus = 'searching' | 'accepted' | 'picked_up' | 'delivered' | 'cancelled';

export interface Courier {
  user_id: string;
  name: string;
  phone: string;
  cpf: string;
  city: string;
  state: string;
  vehicle: 'moto' | 'bike' | 'carro';
  plate: string | null;
  pix_key: string;
  pix_key_type?: PixKeyType | null;
  cnh_photo: string | null;
  selfie_photo: string | null;
  status: CourierStatus;
  reject_reason: string | null;
  online: boolean;
  lat: number | null;
  lng: number | null;
  location_at: string | null;
  created_at: string;
}

export interface Delivery {
  id: string;
  order_id: string;
  restaurant_id: string;
  courier_id: string | null;
  status: DeliveryStatus;
  fee_courier: number;
  pickup_photo: string | null;
  dropoff_photo: string | null;
  courier_lat: number | null;
  courier_lng: number | null;
  courier_at: string | null;
  notified: number;
  requested_at: string;
  accepted_at: string | null;
  picked_at: string | null;
  delivered_at: string | null;
}

export const VEHICLES: { value: Courier['vehicle']; label: string; emoji: string }[] = [
  { value: 'moto', label: 'Moto', emoji: '🏍️' },
  { value: 'bike', label: 'Bicicleta', emoji: '🚲' },
  { value: 'carro', label: 'Carro', emoji: '🚗' },
];
export const vehicleLabel = (v?: string | null) => VEHICLES.find(x => x.value === v)?.label ?? 'Veículo';

export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'random';
export const PIX_TYPES: { value: PixKeyType; label: string; placeholder: string }[] = [
  { value: 'cpf', label: 'CPF', placeholder: '000.000.000-00' },
  { value: 'phone', label: 'Celular', placeholder: '(87) 99999-9999' },
  { value: 'email', label: 'E-mail', placeholder: 'voce@email.com' },
  { value: 'random', label: 'Aleatória', placeholder: 'chave aleatória (32 caracteres)' },
  { value: 'cnpj', label: 'CNPJ', placeholder: '00.000.000/0000-00' },
];
function validCpf(d: string) {
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (n: number) => { let t = 0; for (let i = 0; i < n; i++) t += Number(d[i]) * (n + 1 - i); const r = (t * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}
/** Palpite do tipo da chave Pix pelo formato digitado. */
export function guessPixType(key: string, cpf?: string): PixKeyType | null {
  const k = key.trim(), d = k.replace(/\D/g, '');
  if (!k) return null;
  if (k.includes('@')) return 'email';
  if (/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(k)) return 'random';
  if (k.startsWith('+')) return 'phone';
  if (cpf && d === cpf.replace(/\D/g, '')) return 'cpf';
  if (d.length === 14) return 'cnpj';
  if (d.length === 11 && (/[.-]/.test(k) || d[2] !== '9' || validCpf(d))) return 'cpf'; // celular tem 9 depois do DDD
  if (d.length >= 10 && d.length <= 13) return 'phone';
  return null;
}
/** Confere se a chave combina com o tipo; devolve a mensagem de erro ou null. */
export function pixKeyError(type: PixKeyType | null | undefined, key: string): string | null {
  const k = key.trim(), d = k.replace(/\D/g, '');
  if (!type) return 'Escolha o tipo da chave Pix';
  if (type === 'cpf' && d.length !== 11) return 'Chave CPF deve ter 11 números';
  if (type === 'cnpj' && d.length !== 14) return 'Chave CNPJ deve ter 14 números';
  if (type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(k)) return 'E-mail da chave Pix inválido';
  if (type === 'phone' && (d.length < 10 || d.length > 13)) return 'Celular da chave Pix: informe com DDD';
  if (type === 'random' && !/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(k)) return 'Chave aleatória inválida (copie do app do seu banco)';
  return null;
}

export const money = (n: number | string | null | undefined) => `R$ ${Number(n ?? 0).toFixed(2).replace('.', ',')}`;

/** O app do entregador abre direto em drive.papumdelivery.com.br (ou em /entregador no site). */
export const isDriveHost = () => typeof window !== 'undefined' && window.location.hostname.startsWith('drive.');

/** Link do Google Maps para um endereço (ou coordenadas). */
export function mapsLink(q: string | { lat: number; lng: number }) {
  const query = typeof q === 'string' ? q : `${q.lat},${q.lng}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}`;
}

/** Envia uma foto para a pasta privada do entregador; devolve o caminho no armazenamento. */
export async function uploadCourierPhoto(file: File, folder: 'docs' | 'entregas'): Promise<string> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Faça login de novo.');
  const body = await compressImage(file, 1400, 0.8);
  const ext = body.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${user.id}/${folder}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const { error } = await supabase.storage.from('entregadores').upload(path, body, { contentType: body.type || 'image/jpeg', upsert: false });
  if (error) throw error;
  return path;
}

/** Link temporário (1 h) para ver uma foto privada. */
export function useSignedUrl(path: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!path) { setUrl(null); return; }
    let alive = true;
    supabase.storage.from('entregadores').createSignedUrl(path, 3600).then(({ data }) => { if (alive) setUrl(data?.signedUrl ?? null); });
    return () => { alive = false; };
  }, [path]);
  return url;
}

/** Corrida de um pedido (loja e cliente), atualizada em tempo real. */
export function useOrderDelivery(orderId: string | null | undefined) {
  const [delivery, setDelivery] = useState<Delivery | null>(null);
  const [courierName, setCourierName] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!orderId) return;
    const { data } = await supabase.from('deliveries').select('*').eq('order_id', orderId).maybeSingle();
    setDelivery((data as Delivery) ?? null);
  }, [orderId]);
  useEffect(() => {
    if (!orderId) return;
    void load();
    const ch = supabase.channel(`delivery-${orderId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'deliveries', filter: `order_id=eq.${orderId}` },
        p => setDelivery((p.new as Delivery) ?? null))
      .subscribe();
    const t = setInterval(load, 20000); // reserva, caso o tempo real caia
    return () => { supabase.removeChannel(ch); clearInterval(t); };
  }, [orderId, load]);
  // Nome e veículo do entregador (função pública mínima).
  useEffect(() => {
    if (!delivery?.courier_id || !delivery?.id) { setCourierName(null); return; }
    supabase.rpc('delivery_courier_info', { p_delivery: delivery.id }).then(({ data }) => {
      const d = data as { name?: string; vehicle?: string; plate?: string } | null;
      setCourierName(d?.name ? `${d.name}${d.vehicle ? ` · ${vehicleLabel(d.vehicle)}` : ''}${d.plate ? ` ${d.plate}` : ''}` : null);
    });
  }, [delivery?.courier_id, delivery?.id]);
  return { delivery, courierName, reload: load };
}

/** Corridas de todos os pedidos da loja (para o painel de pedidos). */
export function useStoreDeliveries(restaurantId: string | null | undefined) {
  const [byOrder, setByOrder] = useState<Record<string, Delivery>>({});
  const load = useCallback(async () => {
    if (!restaurantId) return;
    const since = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString();
    const { data } = await supabase.from('deliveries').select('*').eq('restaurant_id', restaurantId).gte('requested_at', since);
    const map: Record<string, Delivery> = {};
    for (const d of (data as Delivery[]) ?? []) map[d.order_id] = d;
    setByOrder(map);
  }, [restaurantId]);
  useEffect(() => {
    if (!restaurantId) return;
    void load();
    const ch = supabase.channel(`store-deliveries-${restaurantId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'deliveries', filter: `restaurant_id=eq.${restaurantId}` },
        p => { const d = p.new as Delivery; if (d?.order_id) setByOrder(prev => ({ ...prev, [d.order_id]: d })); })
      .subscribe();
    const t = setInterval(load, 20000);
    return () => { supabase.removeChannel(ch); clearInterval(t); };
  }, [restaurantId, load]);
  return { byOrder, reload: load };
}

/** Taxa de entrega do Entregador Pá Pum para esta loja (parte do cliente). */
export function useCourierFeeQuote(restaurantId: string | null | undefined, subtotal: number) {
  const [q, setQ] = useState<{ enabled: boolean; client: number; total: number } | null>(null);
  const bucket = Math.floor(subtotal); // evita consultar a cada centavo
  useEffect(() => {
    if (!restaurantId) { setQ(null); return; }
    let alive = true;
    supabase.rpc('courier_fee_quote', { p_restaurant: restaurantId, p_subtotal: subtotal }).then(({ data, error }) => {
      if (alive) setQ(error ? null : (data as any) ?? null);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId, bucket]);
  return q;
}
