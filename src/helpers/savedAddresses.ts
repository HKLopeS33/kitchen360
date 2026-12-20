import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

export interface SavedAddress { label: string; street: string; number: string; reference: string; neighborhood?: string; }

const key = (uid: string) => `papum-addresses-${uid}`;
const readLocal = (uid: string): SavedAddress[] => { try { return JSON.parse(localStorage.getItem(key(uid)) || '[]'); } catch { return []; } };

/** Endereços salvos do cliente: no perfil (vale em qualquer aparelho) e uma cópia no aparelho. */
export function useSavedAddresses(userId: string | null | undefined) {
  const [list, setList] = useState<SavedAddress[]>(() => (userId ? readLocal(userId) : []));

  useEffect(() => {
    if (!userId) return;
    setList(readLocal(userId));
    supabase.from('profiles').select('saved_addresses').eq('id', userId).maybeSingle().then(({ data, error }) => {
      if (!error && Array.isArray(data?.saved_addresses) && data!.saved_addresses.length) {
        setList(data!.saved_addresses); localStorage.setItem(key(userId), JSON.stringify(data!.saved_addresses));
      }
    });
  }, [userId]);

  const persist = useCallback((next: SavedAddress[]) => {
    if (!userId) return;
    setList(next);
    localStorage.setItem(key(userId), JSON.stringify(next));
    supabase.from('profiles').update({ saved_addresses: next }).eq('id', userId).then(() => {});
  }, [userId]);

  const save = (a: SavedAddress) => persist([a, ...list.filter(x => x.label.toLowerCase() !== a.label.toLowerCase())].slice(0, 5));
  const remove = (label: string) => persist(list.filter(x => x.label !== label));
  return { list, save, remove };
}
