import { createContext, useContext, useState, useEffect, useRef, type ReactNode } from 'react';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { supabase, type Profile, type UserRole } from '../lib/supabase';
import { forgetAutoLogin, offerSaveLogin } from './savedLogin';
import { detachPushFromUser, syncPushSubscription } from './webPush';

interface AuthContextType {
  user: Profile | null;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string, role: UserRole, address?: string) => Promise<void>;
  logout: () => Promise<void>;
  updateProfile: (data: { name?: string; address?: string; phone?: string; city?: string; state?: string }) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  isLoading: boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

function savedCity(): { city?: string; state?: string } {
  try {
    const v = JSON.parse(localStorage.getItem('papum-city') || 'null');
    return v?.city && v?.state ? { city: String(v.city), state: String(v.state) } : {};
  } catch { return {}; }
}

/* Perfil guardado no aparelho: se a conexão com o servidor falhar, o app
   continua funcionando com o último perfil conhecido (sem tela em branco). */
const PROFILE_CACHE = 'profile-cache';
function cachedProfile(userId: string): Profile | null {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE_CACHE) || 'null');
    return p && p.id === userId ? p : null;
  } catch { return null; }
}
function saveProfileCache(p: Profile | null) {
  try { p ? localStorage.setItem(PROFILE_CACHE, JSON.stringify(p)) : localStorage.removeItem(PROFILE_CACHE); } catch { /* ignore */ }
}

const REQUEST_TIMEOUT_MS = 8000;
let offlineToastShown = false;

/**
 * Busca o perfil. Repete algumas vezes quando o perfil ainda não existe
 * (logo após o cadastro, o trigger do Supabase leva alguns ms). Cada tentativa
 * desiste em 8 s; se o servidor não responder, usa o perfil guardado.
 */
async function fetchProfile(userId: string): Promise<Profile | null> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .abortSignal(ctrl.signal)
        .maybeSingle();
      if (data) { saveProfileCache(data); return data; }
      if (error) throw error; // falha de rede/servidor: não adianta repetir 5 vezes
    } catch {
      const cached = cachedProfile(userId);
      if (!offlineToastShown) {
        offlineToastShown = true;
        void import('sonner').then(({ toast }) =>
          toast.error('Conexão lenta com o servidor. Algumas informações podem demorar a aparecer.', { duration: 6000 }));
      }
      if (cached) return cached;
      if (attempt >= 1) return null;
    } finally {
      clearTimeout(t);
    }
    await new Promise(r => setTimeout(r, 300));
  }
  return null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    // Verifica sessão inicial
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (session?.user && mounted.current) {
        // Mostra o app na hora com o perfil guardado; atualiza em seguida.
        const cached = cachedProfile(session.user.id);
        if (cached) { setUser(cached); setIsLoading(false); }
        const profile = await fetchProfile(session.user.id);
        if (mounted.current && profile) setUser(profile);
      }
      if (mounted.current) setIsLoading(false);
    });

    // Ouve mudanças de autenticação (login, cadastro, logout)
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!mounted.current) return;

      if (session?.user) {
        const cached = cachedProfile(session.user.id);
        if (cached) setUser(prev => prev?.id === cached.id ? prev : cached);
        else setIsLoading(true);
        const profile = await fetchProfile(session.user.id);
        if (mounted.current) {
          if (profile) setUser(profile);
          else if (!cached) setUser(null);
          setIsLoading(false);
        }
      } else {
        saveProfileCache(null);
        setUser(null);
        setIsLoading(false);
      }
    });

    return () => {
      mounted.current = false;
      subscription.unsubscribe();
    };
  }, []);

  const login = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(isAuthRetryableFetchError(error) ? 'Sem conexão com o servidor. Confira a internet e tente de novo.' : 'Email ou senha incorretos');
    offerSaveLogin(email, password);
  };

  const register = async (name: string, email: string, password: string, role: UserRole, address?: string) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      // A cidade escolhida no app vai para o perfil (o banco libera pedidos só dessa cidade).
      options: { data: { name, role, address: address ?? '', ...savedCity() } },
    });
    if (error) throw new Error(error.message);
  };

  const logout = async () => {
    await Promise.all([detachPushFromUser(), forgetAutoLogin()]);
    // Só neste aparelho: sair no celular não pode derrubar o computador da loja.
    await supabase.auth.signOut({ scope: 'local' });
  };

  const updatePassword = async (newPassword: string) => {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message);
  };

  const updateProfile = async (data: { name?: string; address?: string; phone?: string; city?: string; state?: string }) => {
    if (!user) throw new Error('Não autenticado');
    const { data: updated, error } = await supabase
      .from('profiles')
      .update(data)
      .eq('id', user.id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    saveProfileCache(updated as Profile);
    if (mounted.current) setUser(updated as Profile);
  };

  // Liga as notificações push deste aparelho a quem está logado.
  const userId = user?.id;
  useEffect(() => { if (userId) void syncPushSubscription(); }, [userId]);

  return (
    <AuthContext.Provider value={{ user, login, register, logout, updateProfile, updatePassword, isLoading }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
