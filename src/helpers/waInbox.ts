import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { ChatbotState } from '../components/ChatbotCard';
import { loadAlertPrefs, playMessageTone } from './orderAlerts';

export interface Conversation {
  id: string; customer: string; name: string | null; last_message_at: string; last_customer_at: string | null;
  last_preview: string; unread: number; needs_human: boolean; bot_paused_until: string | null;
}

export const isPaused = (c: Pick<Conversation, 'bot_paused_until'>) => !!c.bot_paused_until && new Date(c.bot_paused_until).getTime() > Date.now();
/** O robô não vai responder: é com a loja. */
export const isWaiting = (c: Conversation, botOn: boolean) => c.needs_human || (c.unread > 0 && (!botOn || isPaused(c)));

/** Conversas da loja, atualizadas sozinhas. Toca um aviso quando um cliente espera uma pessoa. */
export function useWaInbox(restaurantId: string | undefined, everyMs: number) {
  const [list, setList] = useState<Conversation[] | null>(null);
  const [state, setState] = useState<ChatbotState | null>(null);
  const [failed, setFailed] = useState(false);
  const heard = useRef<Map<string, string> | null>(null); // conversa → última mensagem já avisada

  const load = useCallback(async () => {
    if (!restaurantId) return;
    const [l, s] = await Promise.all([
      supabase.from('wa_conversations').select('*').eq('restaurant_id', restaurantId).order('last_message_at', { ascending: false }).limit(300),
      supabase.rpc('chatbot_state', { p_restaurant: restaurantId }),
    ]);
    setFailed(!!l.error);
    const st = s.error ? null : (s.data as ChatbotState | null);
    if (st) setState(st);
    if (l.error) return;
    const rows = (l.data ?? []) as Conversation[];
    setList(rows);
    if (!st) return;
    const waiting = rows.filter(c => isWaiting(c, st.enabled && st.allowed));
    const known = heard.current;
    heard.current = new Map(waiting.map(c => [c.id, c.last_customer_at ?? '']));
    if (known && waiting.some(c => known.get(c.id) !== (c.last_customer_at ?? '')) && loadAlertPrefs().sound) playMessageTone();
  }, [restaurantId]);

  useEffect(() => { heard.current = null; setList(null); setState(null); void load(); }, [load]);
  useEffect(() => {
    const t = setInterval(() => void load(), everyMs);
    return () => clearInterval(t);
  }, [load, everyMs]);

  const botOn = !!state?.enabled && !!state.allowed;
  return {
    list, state, failed, botOn, reload: load,
    waiting: (list ?? []).filter(c => isWaiting(c, botOn)).length,
    unread: (list ?? []).filter(c => c.unread > 0).length,
  };
}
export type WaInbox = ReturnType<typeof useWaInbox>;
