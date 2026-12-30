import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Bike, Camera, Check, CheckCircle2, UserRound, Lock, Save, Clock, Loader2, LogOut, MapPin, Navigation, Package, Phone, Power, Store, Wallet, Bell, ShieldCheck, Upload, XCircle,
} from 'lucide-react';
import logo from '../assets/logo.webp';
import { supabase } from '../lib/supabase';
import { useAuth, isGuest } from '../helpers/useAuth';
import { useCity } from '../helpers/useCity';
import { translateError } from '../lib/errorMessages';
import { getPushState, enablePush, type PushState } from '../helpers/webPush';
import { VEHICLES, PIX_TYPES, money, mapsLink, uploadCourierPhoto, useSignedUrl, guessPixType, pixKeyError, type Courier, type PixKeyType } from '../helpers/couriers';

const DeliveryMap = lazy(() => import('../components/DeliveryMap'));

const input = 'w-full h-12 px-4 rounded-xl bg-white border border-[#e6e1d6] text-[15px] text-[#1a1a1a] placeholder:text-[#aaa] focus:outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/15';
const btnRed = 'w-full h-12 rounded-xl bg-[#d90b12] hover:bg-[#b8070d] text-white font-bold flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.99] transition';

/** App do entregador: drive.papumdelivery.com.br (ou /entregador). */
export function CourierApp() {
  const { user: account, isLoading } = useAuth();
  const user = isGuest(account) ? null : account; // entregador precisa de conta com e-mail
  const [courier, setCourier] = useState<Courier | null | undefined>(undefined);
  const [loadError, setLoadError] = useState(false);
  const userId = user?.id;

  // Só mostra o formulário de cadastro quando o banco CONFIRMA que não há cadastro.
  // Falha de rede/sessão ainda carregando tenta de novo (antes caía no formulário).
  const load = useCallback(async () => {
    if (!userId) { setCourier(undefined); return; }
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user?.id === userId) {
        const { data, error } = await supabase.from('couriers').select('*').eq('user_id', userId).maybeSingle();
        if (!error) { setLoadError(false); setCourier((data as Courier) ?? null); return; }
      }
      await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
    }
    setLoadError(true);
  }, [userId]);
  useEffect(() => { setCourier(undefined); void load(); }, [load]);

  useEffect(() => { document.title = 'PaPum Entregador'; }, []);

  if (user && loadError && courier === undefined) {
    return <Shell><Card className="text-center py-8"><p className="font-bold text-[#1a1a1a]">Não foi possível carregar seu cadastro</p><p className="text-sm text-[#666] mt-1">Confira a internet e tente de novo.</p>
      <button onClick={() => { setLoadError(false); void load(); }} className={`${btnRed} mt-4`}>Tentar de novo</button></Card></Shell>;
  }
  if (isLoading || (user && courier === undefined)) {
    return <Shell><div className="py-24 flex justify-center"><Loader2 className="animate-spin text-[#d90b12]" size={32} /></div></Shell>;
  }
  if (!user) return <Shell><CourierAuth /></Shell>;
  if (!courier || courier.status === 'rejected') return <Shell><CourierSignup current={courier ?? null} onDone={load} /></Shell>;
  if (courier.status === 'pending') return <Shell><Waiting courier={courier} onReload={load} /></Shell>;
  if (courier.status === 'blocked') {
    return <Shell><Card><p className="font-bold text-[#1a1a1a]">Cadastro bloqueado</p><p className="text-sm text-[#666] mt-1">Fale com o suporte do PaPum para saber mais.</p></Card></Shell>;
  }
  try { localStorage.setItem('papum-courier', '1'); } catch { /* sem armazenamento */ }
  return <CourierHome courier={courier} onReload={load} />;
}

function Shell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  return (
    <div className="min-h-screen bg-[#f7f5f0]">
      <header className="bg-[#d90b12] text-white">
        <div className="max-w-md mx-auto px-4 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img src={logo} alt="PaPum" className="h-9 w-auto" />
            <span className="text-[13px] font-black uppercase tracking-wider bg-[#ffd000] text-[#1a1a1a] px-2 py-0.5 rounded-md">Entregador</span>
          </div>
          {user && <button onClick={() => void logout()} className="text-white/90 text-sm font-semibold flex items-center gap-1"><LogOut size={16} /> Sair</button>}
        </div>
      </header>
      <main className="max-w-md mx-auto px-4 py-5 pb-16">{children}</main>
    </div>
  );
}

function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`bg-white rounded-2xl shadow-sm p-4 ${className}`}>{children}</div>;
}

// ── Login / criar conta ──────────────────────────────────────────────
function CourierAuth() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<'login' | 'signup'>(() => (localStorage.getItem('papum-courier') ? 'login' : 'signup'));
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 6) { toast.error('A senha precisa ter pelo menos 6 caracteres'); return; }
    setBusy(true);
    try {
      if (mode === 'login') await login(email.trim(), password);
      else await register(name.trim(), email.trim(), password, 'client');
    } catch (err) {
      toast.error(translateError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-3xl bg-[#1a1a1a] text-white p-5 overflow-hidden relative">
        <p className="text-[24px] font-black leading-tight">Faça entregas e ganhe na sua cidade 🛵</p>
        <ul className="mt-3 space-y-1.5 text-[14px] text-white/85">
          <li className="flex gap-2"><Check size={18} className="text-[#ffd000] shrink-0" /> Corridas perto de você, quem aceitar primeiro leva</li>
          <li className="flex gap-2"><Check size={18} className="text-[#ffd000] shrink-0" /> Você vê o valor antes de aceitar</li>
          <li className="flex gap-2"><Check size={18} className="text-[#ffd000] shrink-0" /> Repasse por Pix</li>
        </ul>
      </div>
      <Card>
        <div className="grid grid-cols-2 gap-1 p-1 bg-[#f5f3ef] rounded-xl mb-4">
          {(['signup', 'login'] as const).map(m => (
            <button key={m} onClick={() => setMode(m)} className={`h-10 rounded-lg text-sm font-bold ${mode === m ? 'bg-white shadow-sm text-[#1a1a1a]' : 'text-[#777]'}`}>
              {m === 'signup' ? 'Quero ser entregador' : 'Já tenho conta'}
            </button>
          ))}
        </div>
        <form onSubmit={submit} className="space-y-3">
          {mode === 'signup' && <input className={input} placeholder="Nome completo" value={name} onChange={e => setName(e.target.value)} required minLength={3} />}
          <input className={input} type="email" placeholder="E-mail" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" />
          <input className={input} type="password" placeholder="Senha (mín. 6 caracteres)" value={password} onChange={e => setPassword(e.target.value)} required autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
          <button className={btnRed} disabled={busy}>{busy && <Loader2 size={18} className="animate-spin" />}{mode === 'signup' ? 'Criar conta e continuar' : 'Entrar'}</button>
          {mode === 'login' && <Link to="/esqueci-senha" className="block text-center text-sm text-[#d90b12] font-semibold">Esqueci minha senha</Link>}
          {mode === 'signup' && <p className="text-center text-[13px] text-[#666]">Já é entregador cadastrado? <button type="button" onClick={() => setMode('login')} className="font-bold text-[#d90b12]">Entrar na minha conta</button></p>}
        </form>
      </Card>
    </div>
  );
}

// ── Cadastro (documentos) ────────────────────────────────────────────
function PhotoField({ label, hint, path, onPath, capture }: { label: string; hint: string; path: string | null; onPath: (p: string) => void; capture?: 'user' | 'environment' }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const signed = useSignedUrl(preview ? null : path);
  async function pick(f?: File | null) {
    if (!f) return;
    setBusy(true);
    try {
      const p = await uploadCourierPhoto(f, 'docs');
      setPreview(URL.createObjectURL(f));
      onPath(p);
    } catch (err) { toast.error(translateError(err, 'Não foi possível enviar a foto.')); }
    finally { setBusy(false); if (ref.current) ref.current.value = ''; }
  }
  const shown = preview ?? signed;
  return (
    <button type="button" onClick={() => ref.current?.click()} className="relative w-full aspect-[4/3] rounded-2xl border-2 border-dashed border-[#e0d9c8] bg-[#fbfaf7] overflow-hidden flex flex-col items-center justify-center text-center p-2">
      {shown ? <img src={shown} alt={label} className="absolute inset-0 w-full h-full object-cover" /> : (
        <>
          {busy ? <Loader2 className="animate-spin text-[#d90b12]" /> : <Camera className="text-[#d90b12]" />}
          <span className="mt-1 text-[13px] font-bold text-[#1a1a1a]">{label}</span>
          <span className="text-[11px] text-[#888]">{hint}</span>
        </>
      )}
      {shown && <span className="absolute bottom-1.5 inset-x-1.5 text-[11px] font-bold bg-white/95 rounded-full py-1">{busy ? 'Enviando…' : `${label} ✓ · trocar`}</span>}
      <input ref={ref} type="file" accept="image/*" capture={capture} className="hidden" onChange={e => void pick(e.target.files?.[0])} />
    </button>
  );
}

function CourierSignup({ current, onDone }: { current: Courier | null; onDone: () => void }) {
  const { user } = useAuth();
  const { city: myCity } = useCity();
  const [f, setF] = useState({
    name: current?.name ?? user?.name ?? '', phone: current?.phone ?? user?.phone ?? '', cpf: current?.cpf ?? '',
    city: current?.city ?? myCity.city, state: current?.state ?? myCity.state,
    vehicle: (current?.vehicle ?? 'moto') as Courier['vehicle'], plate: current?.plate ?? '', pix_key: current?.pix_key ?? '', pix_key_type: (current?.pix_key_type ?? null) as PixKeyType | null,
    cnh_photo: current?.cnh_photo ?? null as string | null, selfie_photo: current?.selfie_photo ?? null as string | null,
  });
  const [terms, setTerms] = useState(!!current);
  const [busy, setBusy] = useState(false);
  const [dupEmail, setDupEmail] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF(p => ({ ...p, [k]: e.target.value }));
  const needsCnh = f.vehicle !== 'bike';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    const cpf = f.cpf.replace(/\D/g, '');
    if (cpf.length !== 11) { toast.error('CPF deve ter 11 números'); return; }
    if (needsCnh && !f.plate.trim()) { toast.error('Informe a placa do veículo'); return; }
    if (needsCnh && !f.cnh_photo) { toast.error('Envie a foto da CNH'); return; }
    if (!f.selfie_photo) { toast.error('Envie uma selfie'); return; }
    const pixErr = pixKeyError(f.pix_key_type, f.pix_key);
    if (pixErr) { toast.error(pixErr); return; }
    if (!terms) { toast.error('Aceite o termo do entregador'); return; }
    setBusy(true);
    // CPF já cadastrado em outra conta: orienta a entrar com ela (evita cadastro duplicado).
    if (!current) {
      const { data: owner, error: dupErr } = await supabase.rpc('courier_cpf_in_use', { p_cpf: cpf });
      if (!dupErr && owner) { setBusy(false); setDupEmail(String(owner)); return; }
    }
    const row = {
      user_id: user.id, name: f.name.trim(), phone: f.phone.trim(), cpf, city: f.city.trim(), state: f.state.trim().toUpperCase().slice(0, 2),
      vehicle: f.vehicle, plate: f.plate.trim().toUpperCase() || null, pix_key: f.pix_key.trim(), pix_key_type: f.pix_key_type, cnh_photo: f.cnh_photo, selfie_photo: f.selfie_photo,
    };
    const { error } = await withoutMissingPixType(row, r => current
      ? supabase.from('couriers').update(r).eq('user_id', user.id)
      : supabase.from('couriers').insert(r));
    setBusy(false);
    if (error) { toast.error(translateError(error)); return; }
    toast.success('Cadastro enviado! Vamos analisar e te avisar.');
    onDone();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {dupEmail && (
        <div className="rounded-2xl bg-[#fff4d6] border border-[#f1d58a] p-4 text-sm text-[#5c4a1a]">
          <p className="font-bold text-[#1a1a1a]">Você já tem cadastro de entregador</p>
          <p className="mt-1">Este CPF está cadastrado na conta <b>{dupEmail}</b>. Saia e entre com esse e-mail para ver suas corridas.</p>
          <p className="mt-1 text-[12px]">Esqueceu a senha? Use “Esqueci minha senha” na tela de entrar. Não reconhece esse e-mail? Fale com o suporte do PaPum.</p>
        </div>
      )}
      {current?.status === 'rejected' && (
        <div className="rounded-2xl bg-red-50 border border-red-200 p-4 text-sm text-red-800">
          <p className="font-bold flex items-center gap-1.5"><XCircle size={16} /> Cadastro não aprovado</p>
          <p className="mt-1">{current.reject_reason || 'Confira seus dados e fotos e envie de novo.'}</p>
        </div>
      )}
      {!current && <WrongAccountHint />}
      <div>
        <h1 className="text-[22px] font-black text-[#1a1a1a]">Seu cadastro</h1>
        <p className="text-sm text-[#666]">Leva 2 minutos. Depois da aprovação você já pode receber corridas.</p>
      </div>
      <Card className="space-y-3">
        <p className="font-bold text-[#1a1a1a]">Dados pessoais</p>
        <input className={input} placeholder="Nome completo" value={f.name} onChange={set('name')} required minLength={3} />
        <input className={input} placeholder="WhatsApp com DDD" inputMode="tel" value={f.phone} onChange={set('phone')} required minLength={8} />
        <input className={input} placeholder="CPF (só números)" inputMode="numeric" value={f.cpf} onChange={set('cpf')} required />
        <div className="flex gap-2">
          <input className={input} placeholder="Cidade onde vai entregar" value={f.city} onChange={set('city')} required />
          <input className={`${input} !w-20 text-center uppercase`} placeholder="UF" maxLength={2} value={f.state} onChange={set('state')} required />
        </div>
      </Card>
      <Card className="space-y-3">
        <p className="font-bold text-[#1a1a1a]">Veículo</p>
        <div className="grid grid-cols-3 gap-2">
          {VEHICLES.map(v => (
            <button type="button" key={v.value} onClick={() => setF(p => ({ ...p, vehicle: v.value }))}
              className={`h-16 rounded-xl border-2 flex flex-col items-center justify-center text-[13px] font-bold ${f.vehicle === v.value ? 'border-[#d90b12] bg-[#fff1f1] text-[#d90b12]' : 'border-[#ece7dc] text-[#555]'}`}>
              <span className="text-xl">{v.emoji}</span>{v.label}
            </button>
          ))}
        </div>
        {needsCnh && <input className={`${input} uppercase`} placeholder="Placa (ex.: ABC1D23)" value={f.plate} onChange={set('plate')} />}
      </Card>
      <Card className="space-y-3">
        <p className="font-bold text-[#1a1a1a]">Fotos</p>
        <div className={`grid gap-3 ${needsCnh ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {needsCnh && <PhotoField label="CNH" hint="Foto nítida da CNH aberta" path={f.cnh_photo} onPath={p => setF(x => ({ ...x, cnh_photo: p }))} capture="environment" />}
          <PhotoField label="Selfie" hint="Rosto visível, sem óculos escuros" path={f.selfie_photo} onPath={p => setF(x => ({ ...x, selfie_photo: p }))} capture="user" />
        </div>
        <p className="text-[11px] text-[#888] flex gap-1"><ShieldCheck size={13} className="shrink-0 text-[#2e9e4f]" /> Documentos ficam em pasta privada: só você e o admin do PaPum veem.</p>
      </Card>
      <Card className="space-y-3">
        <p className="font-bold text-[#1a1a1a]">Recebimento</p>
        <PixFields type={f.pix_key_type} value={f.pix_key} cpf={f.cpf} onChange={(t, k) => setF(p => ({ ...p, pix_key_type: t, pix_key: k }))} />
        <p className="text-[12px] text-[#777]">O valor de cada corrida entra no seu saldo e o PaPum faz o repasse por Pix.</p>
      </Card>
      <label className="flex gap-2.5 items-start text-[13px] text-[#444]">
        <input type="checkbox" checked={terms} onChange={e => setTerms(e.target.checked)} className="mt-0.5 w-5 h-5 accent-[#d90b12]" />
        <span>Li e aceito o <Link to="/termo-entregador" target="_blank" className="text-[#d90b12] font-bold underline">Termo do Entregador</Link>: sou autônomo, respondo pelo veículo, documentos e pela conduta no trânsito, e cuido dos pedidos até a entrega.</span>
      </label>
      <button className={btnRed} disabled={busy}>{busy ? <Loader2 size={18} className="animate-spin" /> : <Upload size={18} />} {current ? 'Enviar de novo' : 'Enviar cadastro'}</button>
    </form>
  );
}

/** Já é entregador e caiu no cadastro? Provavelmente entrou com outro e-mail. */
function WrongAccountHint() {
  const { user, logout } = useAuth();
  return (
    <div className="rounded-2xl bg-[#fff7dc] border border-[#f1dc9b] p-3 text-[13px] text-[#5c4300]">
      Você entrou como <b>{user?.email}</b>. Já tem cadastro de entregador com outro e-mail?{' '}
      <button type="button" onClick={() => void logout()} className="font-bold text-[#d90b12] underline">Sair e entrar com a conta certa</button>
    </div>
  );
}

function Waiting({ courier, onReload }: { courier: Courier; onReload: () => void }) {
  return (
    <div className="space-y-4">
      <Card className="text-center py-8">
        <div className="w-16 h-16 mx-auto rounded-full bg-[#fff7dc] flex items-center justify-center text-3xl">⏳</div>
        <p className="mt-3 text-[20px] font-black text-[#1a1a1a]">Cadastro em análise</p>
        <p className="text-sm text-[#666] mt-1 px-4">Oi, {courier.name.split(' ')[0]}! Estamos conferindo seus dados. Você recebe um aviso assim que for aprovado.</p>
        <button onClick={onReload} className="mt-4 text-sm font-bold text-[#d90b12]">Atualizar</button>
      </Card>
      <PushCard />
    </div>
  );
}

function PushCard() {
  const [st, setSt] = useState<PushState | null>(null);
  useEffect(() => { getPushState().then(setSt).catch(() => setSt(null)); }, []);
  if (!st || st === 'on' || st === 'unsupported') return null;
  return (
    <Card className="flex items-center gap-3">
      <span className="w-10 h-10 rounded-full bg-[#fff7dc] text-[#b7791f] flex items-center justify-center shrink-0"><Bell size={18} /></span>
      <div className="flex-1 min-w-0">
        <p className="font-bold text-[14px] text-[#1a1a1a]">Ative os avisos</p>
        <p className="text-[12px] text-[#666]">Para saber na hora quando surgir uma corrida.</p>
      </div>
      {st === 'denied'
        ? <span className="text-[11px] text-[#999] w-24 text-right">Libere nas configurações do celular</span>
        : <button onClick={async () => { try { setSt(await enablePush()); } catch (e) { toast.error(translateError(e)); } }} className="h-9 px-3 rounded-lg bg-[#d90b12] text-white text-[13px] font-bold">Ativar</button>}
    </Card>
  );
}

// ── Início (aprovado) ────────────────────────────────────────────────
type Offer = { delivery_id: string; store_name: string; store_address: string; distance_km: number; fee: number; items: number; requested_at: string; neighborhood?: string | null; extra?: boolean };
type Current = {
  id: string; status: 'accepted' | 'picked_up'; fee: number; order_number: number; items: { name: string; quantity: number; options?: { name: string }[]; note?: string }[];
  notes: string | null; client_name: string; client_phone: string | null; delivery_address: string; neighborhood?: string | null;
  store_name: string; store_address: string; store_phone: string | null; store_lat: number | null; store_lng: number | null; city: string; state: string;
};

function useCourierLocation(active: boolean, online: boolean) {
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const last = useRef(0);
  const latest = useRef<{ lat: number; lng: number } | null>(null);
  useEffect(() => {
    if (!active) return;
    if (!('geolocation' in navigator)) { setError('Este aparelho não informa a localização.'); return; }
    const send = (force = false) => {
      const p = latest.current;
      if (!p) return;
      if (!force && Date.now() - last.current < 12000) return;
      last.current = Date.now();
      void supabase.rpc('courier_ping', { p_lat: p.lat, p_lng: p.lng, p_online: online });
    };
    const id = navigator.geolocation.watchPosition(
      g => { latest.current = { lat: g.coords.latitude, lng: g.coords.longitude }; setPos(latest.current); setError(null); send(); },
      e => setError(e.code === 1 ? 'Permita o acesso à localização para receber corridas.' : 'Não foi possível pegar sua localização.'),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
    );
    const t = setInterval(() => send(true), 15000);
    // Mantém a tela acesa enquanto está disponível (o app precisa ficar aberto).
    let lock: any = null;
    const wake = async () => { try { lock = await (navigator as any).wakeLock?.request('screen'); } catch { /* sem suporte */ } };
    void wake();
    const onVis = () => { if (document.visibilityState === 'visible') { void wake(); send(true); } };
    document.addEventListener('visibilitychange', onVis);
    return () => { navigator.geolocation.clearWatch(id); clearInterval(t); document.removeEventListener('visibilitychange', onVis); lock?.release?.(); };
  }, [active, online]);
  return { pos, error };
}

function CourierHome({ courier, onReload }: { courier: Courier; onReload: () => void }) {
  const [tab, setTab] = useState<'runs' | 'money' | 'profile'>('runs');
  const [online, setOnline] = useState(courier.online);
  const [runs, setRuns] = useState<Current[]>([]);
  const [stop, setStop] = useState<string | null>(null); // parada escolhida; vazio = a primeira da ordem
  const current = runs.find(x => x.id === stop) ?? runs[0] ?? null;
  const [offers, setOffers] = useState<Offer[]>([]);
  const seen = useRef(new Set<string>());
  const { pos, error: geoError } = useCourierLocation(online || !!current, online);

  const loadCurrent = useCallback(async () => {
    const { data, error } = await supabase.rpc('courier_runs');
    if (!error) { setRuns((data as Current[]) ?? []); return; }
    if (!/courier_runs|schema cache/i.test(error.message)) return; // sem rede: mantém a corrida na tela
    const old = await supabase.rpc('courier_current'); // banco ainda sem as corridas agrupadas
    if (!old.error) setRuns(old.data ? [old.data as Current] : []);
  }, []);
  const loadOffers = useCallback(async () => {
    if (!online) { setOffers([]); return; }
    const { data } = await supabase.rpc('courier_offers');
    const list = (data as Offer[]) ?? [];
    if (list.some(o => !seen.current.has(o.delivery_id))) navigator.vibrate?.([200, 100, 200]);
    list.forEach(o => seen.current.add(o.delivery_id));
    setOffers(list);
  }, [online]);

  useEffect(() => { void loadCurrent(); const t = setInterval(loadCurrent, 15000); return () => clearInterval(t); }, [loadCurrent]);
  useEffect(() => { void loadOffers(); const t = setInterval(loadOffers, 8000); return () => clearInterval(t); }, [loadOffers]);

  async function toggleOnline() {
    const next = !online;
    if (next && !pos) {
      // Pede a localização já no toque (o navegador exige um gesto).
      try {
        const g = await new Promise<GeolocationPosition>((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 15000 }));
        await supabase.rpc('courier_ping', { p_lat: g.coords.latitude, p_lng: g.coords.longitude, p_online: true });
      } catch {
        toast.error('Permita o acesso à localização para ficar disponível.');
        return;
      }
    } else if (pos) {
      await supabase.rpc('courier_ping', { p_lat: pos.lat, p_lng: pos.lng, p_online: next });
    } else {
      await supabase.from('couriers').update({ online: next }).eq('user_id', courier.user_id);
    }
    setOnline(next);
    toast(next ? 'Você está disponível. Deixe o app aberto.' : 'Você ficou indisponível.');
    if (!next) onReload();
  }

  async function accept(id: string) {
    const { error } = await supabase.rpc('courier_accept', { p_delivery: id });
    if (error) { toast.error(translateError(error)); void loadOffers(); return; }
    toast.success(runs.length ? 'Pedido somado à sua corrida!' : 'Corrida aceita! Vá até a loja.');
    await loadCurrent();
    void loadOffers();
  }

  const extras = current ? offers.filter(o => o.extra) : [];

  return (
    <div className="min-h-screen bg-[#f7f5f0]">
      <header className="bg-[#d90b12] text-white">
        <div className="max-w-md mx-auto px-4 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <img src={logo} alt="PaPum" className="h-9 w-auto" />
              <span className="text-[13px] font-black uppercase tracking-wider bg-[#ffd000] text-[#1a1a1a] px-2 py-0.5 rounded-md">Entregador</span>
            </div>
            <LogoutBtn />
          </div>
          <p className="mt-3 text-white/85 text-sm">Olá, <b className="text-white">{courier.name.split(' ')[0]}</b> · {courier.city}/{courier.state}</p>
          <button onClick={() => void toggleOnline()} disabled={!!current}
            className={`mt-3 w-full h-14 rounded-2xl flex items-center justify-center gap-2 text-[16px] font-black shadow-lg transition ${online ? 'bg-[#2e9e4f] text-white' : 'bg-white text-[#1a1a1a]'} disabled:opacity-80`}>
            <Power size={20} /> {current ? (runs.length > 1 ? `Em corrida com ${runs.length} pedidos` : 'Em corrida') : online ? 'Disponível · toque para pausar' : 'Ficar disponível'}
          </button>
        </div>
      </header>

      <main className="max-w-md mx-auto px-4 py-4 pb-24 space-y-4">
        {geoError && (online || current) && <div className="rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm p-3">{geoError}</div>}
        <PushCard />

        <div className="grid grid-cols-3 gap-1 p-1 bg-white rounded-xl shadow-sm">
          {([['runs', 'Corridas', Package], ['money', 'Ganhos', Wallet], ['profile', 'Perfil', UserRound]] as const).map(([k, l, Icon]) => (
            <button key={k} onClick={() => setTab(k)} className={`h-10 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 ${tab === k ? 'bg-[#1a1a1a] text-white' : 'text-[#666]'}`}>
              <Icon size={16} /> {l}
            </button>
          ))}
        </div>

        {tab === 'profile' ? <Profile courier={courier} busy={!!current} onSaved={onReload} /> : tab === 'money' ? <Earnings /> : current ? (
          <>
            {extras.map(o => (
              <Card key={o.delivery_id} className="border-2 border-[#2e9e4f]">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-black text-[17px] text-[#1a1a1a]">Mais um na mesma direção</p>
                    <p className="text-sm text-[#555]">Retirar em <b>{o.store_name}</b>{o.neighborhood && <> e entregar em <b>{o.neighborhood}</b></>}</p>
                  </div>
                  <p className="text-[22px] font-black text-[#1b7a3a] shrink-0">+ {money(o.fee)}</p>
                </div>
                <button onClick={() => void accept(o.delivery_id)} className="mt-3 w-full h-12 rounded-xl bg-[#1b7a3a] text-white font-bold flex items-center justify-center gap-2"><Check size={18} /> Levar junto</button>
              </Card>
            ))}
            {runs.length > 1 && <Stops runs={runs} current={current.id} onPick={setStop} />}
            <CurrentRun key={current.id + current.status} run={current} me={pos} onChange={async () => { setStop(null); await loadCurrent(); }} />
          </>
        ) : !online ? (
          <Card className="text-center py-8">
            <Bike className="mx-auto text-[#d90b12]" size={36} />
            <p className="mt-2 font-bold text-[#1a1a1a]">Você está indisponível</p>
            <p className="text-sm text-[#666] mt-1">Toque em “Ficar disponível” para receber corridas perto de você.</p>
          </Card>
        ) : offers.length === 0 ? (
          <Card className="text-center py-8">
            <div className="relative w-14 h-14 mx-auto">
              <span className="absolute inset-0 rounded-full bg-[#2e9e4f]/30 animate-ping" />
              <span className="relative w-14 h-14 rounded-full bg-[#2e9e4f] text-white flex items-center justify-center"><Navigation size={24} /></span>
            </div>
            <p className="mt-3 font-bold text-[#1a1a1a]">Procurando corridas…</p>
            <p className="text-sm text-[#666] mt-1">Deixe o app aberto. Avisamos quando uma loja perto pedir entregador.</p>
          </Card>
        ) : (
          <div className="space-y-3">
            <p className="text-[13px] font-bold text-[#555]">{offers.length} {offers.length === 1 ? 'corrida disponível' : 'corridas disponíveis'}</p>
            {offers.map(o => (
              <Card key={o.delivery_id} className="border-2 border-[#ffd000]">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-black text-[17px] text-[#1a1a1a] flex items-center gap-1.5"><Store size={17} className="text-[#d90b12]" /> {o.store_name}</p>
                    <p className="text-[13px] text-[#666] mt-0.5">{o.store_address}</p>
                    <p className="text-[12px] text-[#888] mt-1 flex items-center gap-3">
                      <span className="flex items-center gap-1"><MapPin size={12} /> {o.distance_km.toFixed(1).replace('.', ',')} km de você</span>
                      <span className="flex items-center gap-1"><Package size={12} /> {o.items} {o.items === 1 ? 'item' : 'itens'}</span>
                    </p>
                    {o.neighborhood && <p className="text-[13px] text-[#555] mt-1">Entregar em <b>{o.neighborhood}</b></p>}
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[11px] text-[#888] font-semibold">Você ganha</p>
                    <p className="text-[22px] font-black text-[#2e9e4f]">{money(o.fee)}</p>
                  </div>
                </div>
                <button onClick={() => void accept(o.delivery_id)} className={`${btnRed} mt-3`}><Check size={18} /> Aceitar corrida</button>
              </Card>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

function LogoutBtn() {
  const { logout } = useAuth();
  return <button onClick={() => void logout()} className="text-white/90 text-sm font-semibold flex items-center gap-1"><LogOut size={16} /> Sair</button>;
}

function ProofPhoto({ label, path, onPath }: { label: string; path: string | null; onPath: (p: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  async function pick(f?: File | null) {
    if (!f) return;
    setBusy(true);
    try { const p = await uploadCourierPhoto(f, 'entregas'); setPreview(URL.createObjectURL(f)); onPath(p); }
    catch (err) { toast.error(translateError(err, 'Não foi possível enviar a foto.')); }
    finally { setBusy(false); if (ref.current) ref.current.value = ''; }
  }
  return (
    <button type="button" onClick={() => ref.current?.click()}
      className={`w-full rounded-2xl border-2 border-dashed overflow-hidden flex items-center gap-3 p-2 text-left ${path ? 'border-[#2e9e4f] bg-[#effaf2]' : 'border-[#e0d9c8] bg-[#fbfaf7]'}`}>
      <span className="w-16 h-16 rounded-xl bg-white flex items-center justify-center overflow-hidden shrink-0">
        {preview ? <img src={preview} alt="" className="w-full h-full object-cover" /> : busy ? <Loader2 className="animate-spin text-[#d90b12]" /> : <Camera className="text-[#d90b12]" />}
      </span>
      <span className="text-[14px] font-bold text-[#1a1a1a]">{path ? `${label} ✓` : label}<span className="block text-[12px] font-normal text-[#777]">{path ? 'Toque para tirar outra' : 'Obrigatória · toque para abrir a câmera'}</span></span>
      <input ref={ref} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => void pick(e.target.files?.[0])} />
    </button>
  );
}

/** Paradas da corrida com mais de um pedido: retira todos, depois entrega. */
function Stops({ runs, current, onPick }: { runs: Current[]; current: string; onPick: (id: string) => void }) {
  const toPick = runs.filter(r => r.status === 'accepted').length;
  const on = runs.find(r => r.id === current);
  return (
    <Card>
      <p className="font-bold text-[#1a1a1a]">Suas paradas <span className="font-normal text-[#555]">· {money(runs.reduce((t, r) => t + Number(r.fee), 0))} no total</span></p>
      <ol className="mt-2 space-y-1.5">
        {runs.map((r, i) => (
          <li key={r.id}>
            <button onClick={() => onPick(r.id)} aria-current={r.id === current ? 'step' : undefined} className={`w-full rounded-xl p-2.5 flex items-center gap-3 text-left border-2 ${r.id === current ? 'border-[#d90b12] bg-[#fff6f6]' : 'border-[#ece7dc] bg-white'}`}>
              <span className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-sm font-black ${r.id === current ? 'bg-[#d90b12] text-white' : 'bg-[#f0ece4] text-[#444]'}`}>{i + 1}</span>
              <span className="min-w-0 text-sm text-[#1a1a1a]">
                <b>{r.status === 'accepted' ? `Retirar em ${r.store_name}` : `Entregar para ${r.client_name || 'cliente'}`}</b>
                <span className="block text-[13px] text-[#555]">Pedido #{r.order_number}{r.neighborhood && `, ${r.status === 'accepted' ? 'vai para ' : ''}${r.neighborhood}`}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      {on?.status === 'picked_up' && toPick > 0 && <p className="mt-2 text-[13px] font-semibold text-[#6b4400] bg-[#fff3cc] rounded-lg px-3 py-2">Ainda {toPick === 1 ? 'falta retirar 1 pedido' : `faltam retirar ${toPick} pedidos`}. Retire tudo antes de sair para entregar.</p>}
    </Card>
  );
}

function CurrentRun({ run, me, onChange }: { run: Current; me: { lat: number; lng: number } | null; onChange: () => void | Promise<void> }) {
  const [photo, setPhoto] = useState<string | null>(null);
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const [busy, setBusy] = useState(false);
  const picking = run.status === 'accepted';
  useEffect(() => { setPhoto(null); setChecked({}); }, [run.status, run.id]);
  const store = run.store_lat != null && run.store_lng != null ? { lat: run.store_lat, lng: run.store_lng } : null;
  const allChecked = run.items.every((_, i) => checked[i]);

  async function confirm() {
    if (!photo) { toast.error('Tire a foto primeiro'); return; }
    if (picking && !allChecked) { toast.error('Confira todos os itens'); return; }
    setBusy(true);
    const { error } = await supabase.rpc(picking ? 'courier_pickup' : 'courier_deliver', { p_delivery: run.id, p_photo: photo });
    setBusy(false);
    if (error) { toast.error(translateError(error)); return; }
    toast.success(picking ? 'Retirada confirmada!' : `Entrega concluída! ${money(run.fee)} no seu saldo 🎉`);
    onChange();
  }

  const phoneLink = (p?: string | null) => p ? `tel:${p.replace(/\D/g, '')}` : undefined;
  const wa = (p?: string | null) => { const d = (p ?? '').replace(/\D/g, ''); return d ? `https://wa.me/${d.length <= 11 ? '55' + d : d}` : undefined; };

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {['Retirar na loja', 'Entregar ao cliente'].map((s, i) => {
          const done = i === 0 ? !picking : false; const on = i === 0 ? picking : !picking;
          return (
            <div key={s} className={`flex-1 rounded-xl px-3 py-2 text-[12px] font-bold flex items-center gap-1.5 ${on ? 'bg-[#1a1a1a] text-white' : done ? 'bg-[#e6f6ea] text-[#1b7a3a]' : 'bg-white text-[#999]'}`}>
              {done ? <CheckCircle2 size={14} /> : <span>{i + 1}.</span>} {s}
            </div>
          );
        })}
      </div>

      <Suspense fallback={<div className="skeleton h-48 rounded-2xl" />}>
        <DeliveryMap store={store} me={me} className="h-48" />
      </Suspense>

      <Card>
        <div className="flex items-center justify-between">
          <p className="text-[12px] font-bold text-[#888] uppercase tracking-wide">Pedido #{run.order_number}</p>
          <p className="text-[15px] font-black text-[#2e9e4f]">{money(run.fee)}</p>
        </div>
        {picking ? (
          <>
            <p className="mt-2 font-black text-[18px] text-[#1a1a1a] flex items-center gap-1.5"><Store size={18} className="text-[#d90b12]" /> {run.store_name}</p>
            <p className="text-sm text-[#555]">{run.store_address}</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <a href={store ? mapsLink(store) : mapsLink(`${run.store_address}, ${run.city} - ${run.state}`)} target="_blank" rel="noopener noreferrer" className="h-11 rounded-xl bg-[#1a1a1a] text-white text-sm font-bold flex items-center justify-center gap-1.5"><Navigation size={16} /> Ir até a loja</a>
              <a href={phoneLink(run.store_phone)} className={`h-11 rounded-xl border border-[#e6e1d6] text-sm font-bold flex items-center justify-center gap-1.5 ${run.store_phone ? 'text-[#1a1a1a]' : 'text-[#bbb] pointer-events-none'}`}><Phone size={16} /> Ligar</a>
            </div>
          </>
        ) : (
          <>
            <p className="mt-2 font-black text-[18px] text-[#1a1a1a] flex items-center gap-1.5"><MapPin size={18} className="text-[#d90b12]" /> {run.client_name || 'Cliente'}</p>
            <p className="text-sm text-[#555]">{run.delivery_address}</p>
            {run.notes && <p className="mt-1 text-[13px] text-[#7a5300] bg-[#fff7dc] rounded-lg px-2 py-1">Obs.: {run.notes}</p>}
            <div className="mt-3 grid grid-cols-3 gap-2">
              <a href={mapsLink(`${run.delivery_address}, ${run.city} - ${run.state}`)} target="_blank" rel="noopener noreferrer" className="col-span-3 h-11 rounded-xl bg-[#1a1a1a] text-white text-sm font-bold flex items-center justify-center gap-1.5"><Navigation size={16} /> Abrir rota até o cliente</a>
              <a href={phoneLink(run.client_phone)} className={`h-10 rounded-xl border border-[#e6e1d6] text-sm font-bold flex items-center justify-center gap-1.5 ${run.client_phone ? 'text-[#1a1a1a]' : 'text-[#bbb] pointer-events-none'}`}><Phone size={15} /> Ligar</a>
              <a href={wa(run.client_phone)} target="_blank" rel="noopener noreferrer" className={`col-span-2 h-10 rounded-xl bg-[#1fa855] text-white text-sm font-bold flex items-center justify-center gap-1.5 ${run.client_phone ? '' : 'opacity-40 pointer-events-none'}`}>WhatsApp do cliente</a>
            </div>
          </>
        )}
      </Card>

      <Card>
        <p className="font-bold text-[#1a1a1a] mb-2">{picking ? 'Confira os itens na retirada' : 'Itens do pedido'}</p>
        <ul className="space-y-1.5">
          {run.items.map((it, i) => (
            <li key={i}>
              <label className="flex items-start gap-2.5 text-[14px]">
                {picking && <input type="checkbox" className="mt-0.5 w-5 h-5 accent-[#2e9e4f]" checked={!!checked[i]} onChange={e => setChecked(c => ({ ...c, [i]: e.target.checked }))} />}
                <span><b>{it.quantity}×</b> {it.name}
                  {!!it.options?.length && <span className="block text-[12px] text-[#777]">{it.options.map(o => o.name).join(', ')}</span>}
                  {it.note && <span className="block text-[12px] text-[#7a5300]">“{it.note}”</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </Card>

      <ProofPhoto label={picking ? 'Foto do pedido na retirada' : 'Foto da entrega'} path={photo} onPath={setPhoto} />
      <button onClick={() => void confirm()} disabled={busy || !photo || (picking && !allChecked)} className={btnRed}>
        {busy ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />} {picking ? 'Confirmar retirada' : 'Confirmar entrega'}
      </button>
    </div>
  );
}

/** Tipo + chave Pix. O tipo é sugerido pelo formato, e o entregador pode trocar. */
function PixFields({ type, value, cpf, onChange }: { type: PixKeyType | null; value: string; cpf?: string; onChange: (t: PixKeyType | null, k: string) => void }) {
  const [touched, setTouched] = useState(!!type);
  const ph = PIX_TYPES.find(t => t.value === type)?.placeholder ?? 'Chave Pix';
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {PIX_TYPES.map(t => (
          <button key={t.value} type="button" onClick={() => { setTouched(true); onChange(t.value, value); }}
            className={`h-9 px-3 rounded-full text-[13px] font-bold border ${type === t.value ? 'bg-[#1a1a1a] text-white border-[#1a1a1a]' : 'bg-white text-[#555] border-[#e6e1d6]'}`}>
            {t.label}
          </button>
        ))}
      </div>
      <input className={input} placeholder={ph} value={value} inputMode={type === 'email' || type === 'random' ? 'text' : type ? 'numeric' : 'text'}
        onChange={e => { const k = e.target.value; onChange(touched ? type : guessPixType(k, cpf), k); }} required minLength={3} />
      {value.trim() && pixKeyError(type, value) && <p className="text-[12px] font-semibold text-[#b4432d]">{pixKeyError(type, value)}</p>}
    </div>
  );
}

/** Salva sem o tipo da chave Pix se o banco ainda não tiver essa coluna (SQL de repasses não rodado). */
async function withoutMissingPixType<T extends { pix_key_type?: unknown }>(row: T, run: (r: Partial<T>) => PromiseLike<{ error: { message?: string } | null }>) {
  const res = await run(row);
  if (res.error && /pix_key_type/.test(res.error.message ?? '')) {
    const { pix_key_type: _drop, ...rest } = row;
    const retry = await run(rest as Partial<T>);
    if (!retry.error) toast.warning('Dados salvos, mas o tipo da chave Pix ainda não pode ser gravado (o sistema está sendo atualizado). Tente de novo mais tarde.');
    return retry;
  }
  return res;
}

/** Perfil: ver e alterar dados. E-mail, nome e CPF só mudam com o suporte. */
function Profile({ courier, busy, onSaved }: { courier: Courier; busy: boolean; onSaved: () => void }) {
  const { user } = useAuth();
  const [f, setF] = useState({
    phone: courier.phone, city: courier.city, state: courier.state, vehicle: courier.vehicle,
    plate: courier.plate ?? '', pix_key: courier.pix_key, cnh_photo: courier.cnh_photo,
    pix_key_type: (courier.pix_key_type ?? guessPixType(courier.pix_key, courier.cpf)) as PixKeyType | null,
  });
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF(p => ({ ...p, [k]: e.target.value }));
  const needsCnh = f.vehicle !== 'bike';
  const changed = f.phone !== courier.phone || f.city !== courier.city || f.state !== courier.state || f.vehicle !== courier.vehicle
    || f.plate !== (courier.plate ?? '') || f.pix_key !== courier.pix_key || f.cnh_photo !== courier.cnh_photo
    || f.pix_key_type !== (courier.pix_key_type ?? null);

  async function save() {
    if (f.phone.trim().length < 8) { toast.error('Informe o WhatsApp com DDD'); return; }
    const pixErr = pixKeyError(f.pix_key_type, f.pix_key);
    if (pixErr) { toast.error(pixErr); return; }
    if (needsCnh && !f.plate.trim()) { toast.error('Informe a placa do veículo'); return; }
    if (needsCnh && !f.cnh_photo) { toast.error('Para moto ou carro, envie a foto da CNH'); return; }
    setSaving(true);
    const { error } = await withoutMissingPixType({
      phone: f.phone.trim(), city: f.city.trim(), state: f.state.trim().toUpperCase().slice(0, 2), vehicle: f.vehicle,
      plate: needsCnh ? f.plate.trim().toUpperCase() : null, pix_key: f.pix_key.trim(), pix_key_type: f.pix_key_type, cnh_photo: f.cnh_photo,
    }, r => supabase.from('couriers').update(r).eq('user_id', courier.user_id));
    setSaving(false);
    if (error) { toast.error(translateError(error)); return; }
    toast.success('Dados atualizados!');
    onSaved();
  }

  const locked = (label: string, value: string) => (
    <div>
      <p className="text-[12px] font-semibold text-[#888] mb-1">{label}</p>
      <div className="h-12 px-4 rounded-xl bg-[#f5f3ef] border border-[#ece7dc] text-[15px] text-[#555] flex items-center justify-between gap-2">
        <span className="truncate">{value}</span><Lock size={15} className="text-[#aaa] shrink-0" />
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      <Card className="space-y-3">
        <p className="font-bold text-[#1a1a1a]">Conta</p>
        {locked('E-mail', user?.email ?? '')}
        {locked('Nome', courier.name)}
        {locked('CPF', courier.cpf.replace(/^(\d{3})\d{3}\d{3}(\d{2})$/, '$1.***.***-$2'))}
        <p className="text-[12px] text-[#777]">Para alterar e-mail, nome ou CPF, fale com o <Link to="/suporte" className="font-bold text-[#d90b12] underline">suporte do PaPum</Link>.</p>
      </Card>
      <Card className="space-y-3">
        <p className="font-bold text-[#1a1a1a]">Contato e cidade</p>
        <input className={input} placeholder="WhatsApp com DDD" inputMode="tel" value={f.phone} onChange={set('phone')} />
        <div className="flex gap-2">
          <input className={input} placeholder="Cidade" value={f.city} onChange={set('city')} />
          <input className={`${input} !w-20 text-center uppercase`} placeholder="UF" maxLength={2} value={f.state} onChange={set('state')} />
        </div>
      </Card>
      <Card className="space-y-3">
        <p className="font-bold text-[#1a1a1a]">Veículo</p>
        {busy && <p className="text-[12px] text-[#b7791f]">Termine a corrida atual para trocar de veículo.</p>}
        <div className="grid grid-cols-3 gap-2">
          {VEHICLES.map(v => (
            <button type="button" key={v.value} disabled={busy} onClick={() => setF(p => ({ ...p, vehicle: v.value }))}
              className={`h-16 rounded-xl border-2 flex flex-col items-center justify-center text-[13px] font-bold disabled:opacity-50 ${f.vehicle === v.value ? 'border-[#d90b12] bg-[#fff1f1] text-[#d90b12]' : 'border-[#ece7dc] text-[#555]'}`}>
              <span className="text-xl">{v.emoji}</span>{v.label}
            </button>
          ))}
        </div>
        {needsCnh && <input className={`${input} uppercase`} placeholder="Placa (ex.: ABC1D23)" value={f.plate} onChange={set('plate')} disabled={busy} />}
        {needsCnh && <PhotoField label="CNH" hint="Foto nítida da CNH aberta" path={f.cnh_photo} onPath={p => setF(x => ({ ...x, cnh_photo: p }))} capture="environment" />}
      </Card>
      <Card className="space-y-3">
        <p className="font-bold text-[#1a1a1a]">Recebimento</p>
        <PixFields type={f.pix_key_type} value={f.pix_key} cpf={courier.cpf} onChange={(t, k) => setF(p => ({ ...p, pix_key_type: t, pix_key: k }))} />
        <p className="text-[12px] text-[#777]">Os próximos repasses vão para esta chave.</p>
      </Card>
      <button onClick={() => void save()} disabled={!changed || saving} className={btnRed}>
        {saving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />} Salvar alterações
      </button>
    </div>
  );
}

function Earnings() {
  const [rows, setRows] = useState<{ id: string; amount: number; created_at: string; paid_at: string | null }[] | null>(null);
  useEffect(() => {
    supabase.from('courier_earnings').select('id, amount, created_at, paid_at').order('created_at', { ascending: false }).limit(200)
      .then(({ data }) => setRows((data as any) ?? []));
  }, []);
  if (!rows) return <div className="skeleton h-40 rounded-2xl" />;
  const toPay = rows.filter(r => !r.paid_at).reduce((t, r) => t + Number(r.amount), 0);
  const paid = rows.filter(r => r.paid_at).reduce((t, r) => t + Number(r.amount), 0);
  const today = rows.filter(r => new Date(r.created_at).toDateString() === new Date().toDateString());
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Card><p className="text-[12px] text-[#888] font-semibold">A receber</p><p className="text-[24px] font-black text-[#2e9e4f]">{money(toPay)}</p></Card>
        <Card><p className="text-[12px] text-[#888] font-semibold">Hoje</p><p className="text-[24px] font-black text-[#1a1a1a]">{money(today.reduce((t, r) => t + Number(r.amount), 0))}</p><p className="text-[11px] text-[#999]">{today.length} {today.length === 1 ? 'corrida' : 'corridas'}</p></Card>
      </div>
      <p className="text-[12px] text-[#777]">Já recebido: <b>{money(paid)}</b>. O repasse é feito por Pix na sua chave cadastrada.</p>
      <Card className="divide-y divide-[#f0ece4] !p-0">
        {rows.length === 0 && <p className="p-4 text-sm text-[#888] text-center">Suas corridas concluídas aparecem aqui.</p>}
        {rows.map(r => (
          <div key={r.id} className="px-4 py-3 flex items-center justify-between">
            <span className="text-[13px] text-[#555] flex items-center gap-1.5"><Clock size={13} /> {new Date(r.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
            <span className="text-right">
              <b className="text-[14px] text-[#1a1a1a]">{money(r.amount)}</b>
              <span className={`block text-[11px] font-bold ${r.paid_at ? 'text-[#2e9e4f]' : 'text-[#b7791f]'}`}>{r.paid_at ? 'Pago' : 'A receber'}</span>
            </span>
          </div>
        ))}
      </Card>
    </div>
  );
}
