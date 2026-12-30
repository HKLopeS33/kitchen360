import { createContext, useContext, useState, useEffect, useRef, type ReactNode } from 'react';
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import { supabase, hasStoredSession, type Profile, type UserRole } from '../lib/supabase';
import { forgetAutoLogin, offerSaveLogin } from './savedLogin';
import { setTrackUser } from './track';
import { detachPushFromUser, syncPushSubscription } from './webPush';

interface AuthContextType {
  user: Profile | null;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string, role: UserRole, address?: string) => Promise<void>;
  /** Pedido sem cadastro: só nome e WhatsApp. */
  startGuest: (name: string, phone: string) => Promise<Profile>;
  /** Quem pediu sem cadastro cria e-mail e senha e continua com os mesmos pedidos. */
  saveGuest: (email: string, password: string, extra?: { name?: string; address?: string }) => Promise<void>;
  logout: () => Promise<void>;
  updateProfile: (data: { name?: string; address?: string; phone?: string; city?: string; state?: string }) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  isLoading: boolean;
}

/** Pediu sem cadastro: tem sessão neste aparelho, mas não tem e-mail nem senha. */
export const isGuest = (u: Pick<Profile, 'email' | 'role'> | null | undefined) => !!u && u.role === 'client' && !u.email;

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

    let alive = true;
    let turn = 0; // só a mudança mais recente vale (ex.: saiu enquanto o perfil carregava)

    const apply = async (session: Session | null) => {
      const mine = ++turn;
      if (!session?.user) {
        saveProfileCache(null);
        setUser(null);
        setIsLoading(false);
        return;
      }
      // Mostra o app na hora com o perfil guardado; atualiza em seguida.
      const cached = cachedProfile(session.user.id);
      if (cached) { setUser(prev => prev?.id === cached.id ? prev : cached); setIsLoading(false); }
      else setIsLoading(true);
      const profile = await fetchProfile(session.user.id);
      if (!alive || mine !== turn) return;
      if (profile) setUser(profile);
      else if (!cached) setUser(null);
      setIsLoading(false);
    };

    // Ouve mudanças de autenticação (abertura, login, cadastro, logout).
    // Não espera o perfil aqui dentro: o Supabase só termina de renovar o login depois que esta função volta.
    let ready = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!alive) return;
      // Sem internet para renovar o login guardado: a pessoa continua conectada. Tenta de novo abaixo.
      if (!session && event !== 'SIGNED_OUT' && hasStoredSession()) return;
      ready = true;
      void apply(session);
    });

    // Enquanto o login guardado não for renovado, continua tentando.
    void (async () => {
      while (alive && !ready) {
        await supabase.auth.getSession().catch(() => null);
        await new Promise(r => setTimeout(r, 2000));
        if (!alive || ready) return;
        const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
        if (!alive || ready) return;
        if (data.session || !hasStoredSession()) { ready = true; void apply(data.session); }
      }
    })();

    return () => {
      alive = false;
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

  const startGuest = async (name: string, phone: string) => {
    const { data, error } = await supabase.auth.signInAnonymously({ options: { data: { name, phone, role: 'client', ...savedCity() } } });
    if (error || !data.user) {
      throw new Error(error && isAuthRetryableFetchError(error) ? 'Sem conexão com o servidor. Confira a internet e tente de novo.'
        : error?.status === 429 ? 'Muitos pedidos sem cadastro ao mesmo tempo. Tente de novo em alguns minutos ou entre na sua conta.'
        : 'Não foi possível continuar sem cadastro agora. Entre ou crie sua conta para pedir.');
    }
    const profile = await fetchProfile(data.user.id);
    if (!profile) throw new Error('Não foi possível preparar o pedido. Tente de novo.');
    if (mounted.current) setUser(profile);
    return profile;
  };

  const saveGuest = async (email: string, password: string, extra: { name?: string; address?: string } = {}) => {
    if (!user) throw new Error('Não autenticado');
    const { error } = await supabase.auth.updateUser({ email, password });
    if (error) throw new Error(error.message);
    await supabase.auth.refreshSession().catch(() => null);
    const changes = Object.fromEntries(Object.entries(extra).filter(([, v]) => v?.trim()));
    if (Object.keys(changes).length) await supabase.from('profiles').update(changes).eq('id', user.id);
    const profile = await fetchProfile(user.id);
    if (profile && mounted.current) setUser(profile);
    offerSaveLogin(email, password);
  };

  const logout = async () => {
    try { sessionStorage.removeItem('papum-rascunho'); } catch { /* ignore */ } // endereço digitado no carrinho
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
  useEffect(() => { setTrackUser(user); }, [user]);
  useEffect(() => { if (userId) void syncPushSubscription(); }, [userId]);

  return (
    <AuthContext.Provider value={{ user, login, register, startGuest, saveGuest, logout, updateProfile, updatePassword, isLoading }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
