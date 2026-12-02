import { useEffect, useState, useSyncExternalStore } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from './useAuth';

export interface City { city: string; state: string }
export interface CityOption extends City { stores: number }

export const DEFAULT_CITY: City = { city: 'Floresta', state: 'PE' };
const KEY = 'papum-city';

/** Compara cidades sem diferenciar maiúsculas, acentos e espaços. */
export const normCity = (s?: string | null) =>
  (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
export const sameCity = (a?: Partial<City> | null, b?: Partial<City> | null) =>
  normCity(a?.city || DEFAULT_CITY.city) === normCity(b?.city || DEFAULT_CITY.city)
  && (a?.state || DEFAULT_CITY.state).toUpperCase() === (b?.state || DEFAULT_CITY.state).toUpperCase();
export const cityLabel = (c?: Partial<City> | null) => `${c?.city || DEFAULT_CITY.city}, ${(c?.state || DEFAULT_CITY.state).toUpperCase()}`;

/* Cidade escolhida no aparelho (visitante), compartilhada entre as telas. */
function read(): City {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v?.city && v?.state) return { city: String(v.city), state: String(v.state) };
  } catch { /* sem armazenamento */ }
  return DEFAULT_CITY;
}
let current: City = read();
const listeners = new Set<() => void>();
function setLocal(c: City) {
  current = c;
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* ignore */ }
  listeners.forEach(l => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/**
 * Cidade do usuário: a do perfil (cliente logado) ou a escolhida no aparelho.
 * setCity troca nas duas (o banco usa a do perfil para liberar os pedidos).
 */
export function useCity() {
  const { user, updateProfile } = useAuth();
  const local = useSyncExternalStore(subscribe, () => current);
  const profileCity = user && (user as any).city ? { city: (user as any).city as string, state: ((user as any).state as string) || 'PE' } : null;
  const city = profileCity ?? local;

  // Mantém o aparelho alinhado ao perfil depois do login.
  useEffect(() => {
    if (profileCity && !sameCity(profileCity, current)) setLocal(profileCity);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileCity?.city, profileCity?.state]);

  const setCity = async (c: City) => {
    setLocal(c);
    if (user) await updateProfile({ city: c.city, state: c.state });
  };

  return { city, setCity };
}

/** Cidades que têm lojas no app. */
export function useAvailableCities() {
  const [cities, setCities] = useState<CityOption[]>([{ ...DEFAULT_CITY, stores: 0 }]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void supabase.rpc('available_cities').then(({ data, error }) => {
      if (cancelled) return;
      if (!error && Array.isArray(data) && data.length) setCities(data.map((c: any) => ({ city: c.city, state: c.state, stores: Number(c.stores) })));
      setLoaded(true);
    });
    return () => { cancelled = true; };
  }, []);
  return { cities, loaded };
}
