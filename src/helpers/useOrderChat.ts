import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';

export interface ChatMessage {
  id: string;
  order_id: string;
  sender_id: string;
  sender_role: 'client' | 'restaurant' | 'admin';
  body: string;
  read_at: string | null;
  created_at: string;
}

const missing = (m: string) => /order_messages|schema cache|does not exist|Could not find/i.test(m);

/** Conversa de um pedido, em tempo real. */
export function useOrderChat(orderId: string | null, active: boolean) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(true);
  const activeRef = useRef(active);
  activeRef.current = active;

  const markRead = useCallback(async () => {
    if (!orderId) return;
    await supabase.rpc('mark_order_messages_read', { p_order: orderId });
  }, [orderId]);

  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;
    setLoading(true);
    void supabase.from('order_messages').select('*').eq('order_id', orderId).order('created_at')
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error && missing(error.message)) setAvailable(false);
        setMessages((data as ChatMessage[]) ?? []);
        setLoading(false);
      });

    const ch = supabase
      .channel(`chat-${orderId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'order_messages', filter: `order_id=eq.${orderId}` }, payload => {
        const m = payload.new as ChatMessage;
        setMessages(prev => prev.some(x => x.id === m.id) ? prev : [...prev, m]);
        if (activeRef.current) void markRead();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'order_messages', filter: `order_id=eq.${orderId}` }, payload => {
        const m = payload.new as ChatMessage;
        setMessages(prev => prev.map(x => x.id === m.id ? { ...x, ...m } : x));
      })
      .subscribe();

    // Segurança: se o tempo real cair (celular em segundo plano), busca de novo.
    const poll = setInterval(() => {
      if (!activeRef.current) return;
      void supabase.from('order_messages').select('*').eq('order_id', orderId).order('created_at')
        .then(({ data }) => { if (!cancelled && data) setMessages(data as ChatMessage[]); });
    }, 15000);

    return () => { cancelled = true; clearInterval(poll); supabase.removeChannel(ch); };
  }, [orderId, markRead]);

  // Ao abrir a conversa, marca como lidas.
  useEffect(() => { if (active && orderId) void markRead(); }, [active, orderId, markRead, messages.length]);

  const send = async (body: string) => {
    const text = body.trim();
    if (!orderId || !text) return;
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) throw new Error('Entre na sua conta para enviar mensagens.');
    const { data, error } = await supabase.from('order_messages')
      .insert({ order_id: orderId, sender_id: u.user.id, body: text.slice(0, 1000) })
      .select().single();
    if (error) {
      if (missing(error.message)) throw new Error('O chat ainda não está disponível.');
      throw new Error(error.message);
    }
    setMessages(prev => prev.some(x => x.id === (data as ChatMessage).id) ? prev : [...prev, data as ChatMessage]);
  };

  return { messages, loading, available, send };
}

/**
 * Mensagens não lidas por pedido (para os selos nos cards).
 * role "restaurant": da loja; role "client": do cliente.
 */
export function useUnreadChats(role: 'restaurant' | 'client', id: string | null) {
  const [unread, setUnread] = useState<Record<string, number>>({});

  const fetch = useCallback(async () => {
    if (!id) return;
    const col = role === 'restaurant' ? 'restaurant_id' : 'client_id';
    const fromOther = role === 'restaurant' ? ['client', 'admin'] : ['restaurant', 'admin'];
    const { data, error } = await supabase.from('order_messages').select('order_id')
      .eq(col, id).is('read_at', null).in('sender_role', fromOther);
    if (error) return;
    const map: Record<string, number> = {};
    for (const r of data ?? []) map[r.order_id as string] = (map[r.order_id as string] ?? 0) + 1;
    setUnread(map);
  }, [role, id]);

  useEffect(() => {
    if (!id) return;
    void fetch();
    const col = role === 'restaurant' ? 'restaurant_id' : 'client_id';
    const ch = supabase
      .channel(`chat-unread-${role}-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_messages', filter: `${col}=eq.${id}` }, () => { void fetch(); })
      .subscribe();
    const poll = setInterval(() => { void fetch(); }, 20000);
    return () => { clearInterval(poll); supabase.removeChannel(ch); };
  }, [role, id, fetch]);

  return { unread, refresh: fetch };
}
