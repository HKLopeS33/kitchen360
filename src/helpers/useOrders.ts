import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';

export type OrderStatus = 'awaiting_payment' | 'pending' | 'preparing' | 'ready' | 'delivered' | 'cancelled';

export interface OrderItem {
  id: string;
  name: string;
  category: string;
  price: number;
  quantity: number;
  /** Complementos escolhidos (o banco confere e recalcula o preço). */
  options?: { id: string; group?: string; name: string; price: number }[];
  note?: string;
  /** Valor digitado pela loja no pedido de balcão. Item fora do cardápio vem sem id. */
  custom?: boolean;
  original_price?: number;
}

export interface Order {
  id: string;
  order_number: number;
  restaurant_id: string;
  client_id: string | null;
  client_name: string;
  client_email: string;
  items: OrderItem[];
  total: number;
  delivery_address: string;
  status: OrderStatus;
  notes: string;
  created_at: string;
  payment_method?: string;
  payment_status?: string;
  pending_since?: string | null;
  free_shipping?: boolean | null;
  delivery_fee?: number | null;
  /** Cupom com código usado no pedido. */
  discount_code?: string | null;
  courier_fee_total?: number | null;
  /** 'counter' = balcão, lançado pela loja. 'whatsapp' = fechado pelo robô na conversa. */
  source?: string | null;
  /** Conversa de onde veio o pedido do WhatsApp. */
  wa_conversation_id?: string | null;
  /** Dinheiro: "troco para" (vazio = não precisa). */
  change_for?: number | null;
  cancel_reason?: string | null;
  refund_status?: string | null;
  // campos extras do join (só em useOrderTracking)
  restaurant_name?: string;
  restaurant_phone?: string;
  restaurant_image?: string | null;
}

/** Remove itens vazios (pedidos gravados com o bug do item em branco). */
export function cleanOrder<T extends { items?: OrderItem[] }>(o: T): T {
  return { ...o, items: (Array.isArray(o.items) ? o.items : []).filter(i => i && i.name) };
}

/** Pedido vindo do banco com o join restaurants(...) → campos achatados. */
function withRestaurant(row: any): Order {
  const { restaurants: rest, ...order } = row ?? {};
  return cleanOrder({
    ...order,
    restaurant_name: rest?.name,
    restaurant_phone: rest?.phone,
    restaurant_image: rest?.image_url ?? null,
  } as Order);
}

// Hook para o RESTAURANTE acompanhar seus pedidos (com realtime)
export function useRestaurantOrders(restaurantId: string | null) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const loadedOnce = useRef(false);

  const fetch = useCallback(async () => {
    if (!restaurantId) { setIsLoading(false); return; }
    // Só mostra o estado de carregamento na primeira busca — atualizações
    // em segundo plano (polling/realtime) não devem "piscar" a tela
    if (!loadedOnce.current) setIsLoading(true);
    const { data } = await supabase
      .from('orders')
      .select('*')
      .eq('restaurant_id', restaurantId)
      // Pedidos com pagamento ainda não confirmado não são exibidos ao estabelecimento
      .neq('status', 'awaiting_payment')
      .order('created_at', { ascending: false });
    setOrders(((data as Order[]) ?? []).map(cleanOrder));
    loadedOnce.current = true;
    setIsLoading(false);
  }, [restaurantId]);

  useEffect(() => { fetch(); }, [fetch]);

  // Realtime: atualiza automaticamente quando chegar novo pedido
  useEffect(() => {
    if (!restaurantId) return;
    const channel = supabase
      .channel(`orders-restaurant-${restaurantId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'orders',
        filter: `restaurant_id=eq.${restaurantId}`,
      }, (payload) => {
        if (payload.eventType === 'INSERT') {
          const newOrder = cleanOrder(payload.new as Order);
          // Só exibe ao estabelecimento se o pagamento já foi confirmado
          if (newOrder.status !== 'awaiting_payment') {
            setOrders(prev => [newOrder, ...prev]);
          }
        } else if (payload.eventType === 'UPDATE') {
          const updated = cleanOrder(payload.new as Order);
          setOrders(prev => {
            const exists = prev.some(o => o.id === updated.id);
            if (updated.status === 'awaiting_payment') {
              // Continua oculto enquanto aguarda pagamento
              return prev.filter(o => o.id !== updated.id);
            }
            if (exists) return prev.map(o => o.id === updated.id ? updated : o);
            // Pedido acabou de ter o pagamento confirmado: passa a aparecer
            return [updated, ...prev];
          });
        } else if (payload.eventType === 'DELETE') {
          setOrders(prev => prev.filter(o => o.id !== (payload.old as Order).id));
        }
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [restaurantId]);

  // Polling de segurança: garante que novos pedidos sempre apareçam,
  // mesmo se a conexão realtime cair (comum em PWA/mobile em segundo plano)
  useEffect(() => {
    if (!restaurantId) return;
    const interval = setInterval(() => { fetch(); }, 15000);
    return () => clearInterval(interval);
  }, [restaurantId, fetch]);

  const updateStatus = async (orderId: string, status: OrderStatus, reason?: string) => {
    // Atualização otimista: muda o status na tela imediatamente,
    // sem esperar o roundtrip do servidor/realtime/polling
    const extra = status === 'cancelled' && reason ? { cancel_reason: reason } : {};
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, status, ...extra } : o));
    const { error } = await supabase
      .from('orders')
      .update({ status, ...extra })
      .eq('id', orderId);
    if (error) {
      // Reverte em caso de falha
      await fetch();
      throw new Error(error.message);
    }
  };

  const activeOrders = orders.filter(o => ['pending', 'preparing', 'ready'].includes(o.status));
  const historyOrders = orders.filter(o => ['delivered', 'cancelled'].includes(o.status));

  return { orders, activeOrders, historyOrders, isLoading, updateStatus, refetch: fetch };
}

// Função para criar pedido (usada no Cart)
export async function createOrder(payload: {
  restaurantId: string;
  clientId: string;
  clientName: string;
  clientEmail: string;
  items: OrderItem[];
  total: number;
  deliveryAddress: string;
  notes?: string;
  paymentMethod?: string;
  changeFor?: number | null;
  /** Cupom com código: o banco confere e calcula o desconto. */
  discountCode?: string | null;
}): Promise<Order> {
  const { data, error } = await supabase
    .from('orders')
    .insert({
      restaurant_id: payload.restaurantId,
      client_id: payload.clientId,
      client_name: payload.clientName,
      client_email: payload.clientEmail,
      items: payload.items,
      total: payload.total,
      delivery_address: payload.deliveryAddress,
      notes: payload.notes ?? '',
      payment_method: payload.paymentMethod ?? 'pix',
      ...(payload.paymentMethod === 'cash' ? { change_for: payload.changeFor ?? null } : {}),
      ...(payload.discountCode ? { discount_code: payload.discountCode } : {}),
      // O pedido só é enviado ao estabelecimento após a confirmação do pagamento
      // (o webhook do Mercado Pago muda para 'pending' quando aprovado).
      // Para pagar na entrega (dinheiro ou cartão), o banco já envia direto para a loja aceitar.
      status: 'awaiting_payment',
      payment_status: 'pending',
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as Order;
}

// Hook para o CLIENTE ver seu histórico de pedidos
export function useClientOrders(clientId: string | null) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const loadedOnce = useRef(false);

  const fetch = useCallback(async () => {
    if (!clientId) { setIsLoading(false); return; }
    if (!loadedOnce.current) setIsLoading(true);
    const { data } = await supabase
      .from('orders')
      .select('*, restaurants(name, phone, image_url)')
      .eq('client_id', clientId)
      .order('created_at', { ascending: false });
    setOrders((data ?? []).map(withRestaurant));
    loadedOnce.current = true;
    setIsLoading(false);
  }, [clientId]);

  useEffect(() => { fetch(); }, [fetch]);

  useEffect(() => {
    if (!clientId) return;
    const channel = supabase
      .channel(`orders-client-${clientId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'orders',
        filter: `client_id=eq.${clientId}`,
      }, (payload) => {
        if (payload.eventType === 'INSERT') {
          void fetch(); // busca de novo para trazer o nome da loja
        } else if (payload.eventType === 'UPDATE') {
          // O evento não traz a loja: mantém os dados que já tínhamos.
          setOrders(prev => prev.map(o => o.id === payload.new.id
            ? cleanOrder({ ...o, ...(payload.new as Order), restaurant_name: o.restaurant_name, restaurant_phone: o.restaurant_phone, restaurant_image: o.restaurant_image })
            : o));
        }
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [clientId, fetch]);

  useEffect(() => {
    if (!clientId) return;
    const interval = setInterval(() => { fetch(); }, 15000);
    return () => clearInterval(interval);
  }, [clientId, fetch]);

  return { orders, isLoading, refetch: fetch };
}

// Hook para o CLIENTE acompanhar um pedido específico em tempo real
export function useOrderTracking(orderId: string | null) {
  const [order, setOrder] = useState<Order | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const loadedOnce = useRef(false);

  const fetch = useCallback(async () => {
    if (!orderId) { setIsLoading(false); return; }
    if (!loadedOnce.current) setIsLoading(true);
    const { data } = await supabase
      .from('orders')
      .select('*, restaurants(name, phone, image_url)')
      .eq('id', orderId)
      .maybeSingle();
    if (data) setOrder(withRestaurant(data));
    else setNotFound(true);
    loadedOnce.current = true;
    setIsLoading(false);
  }, [orderId]);

  useEffect(() => { fetch(); }, [fetch]);

  // Realtime: atualiza assim que o restaurante mudar o status
  useEffect(() => {
    if (!orderId) return;
    const channel = supabase
      .channel(`order-tracking-${orderId}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'orders',
        filter: `id=eq.${orderId}`,
      }, (payload) => {
        setOrder(prev => cleanOrder({ ...(prev ?? {}), ...(payload.new as Order) } as Order));
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [orderId]);

  // Polling de segurança a cada 10s (garante atualização mesmo sem realtime)
  useEffect(() => {
    if (!orderId) return;
    const interval = setInterval(() => { fetch(); }, 10000);
    return () => clearInterval(interval);
  }, [orderId, fetch]);

  return { order, isLoading, notFound, refetch: fetch };
}
