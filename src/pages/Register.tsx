import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Zap, Eye, EyeOff, User, UtensilsCrossed, Gift, LifeBuoy, Bot, Check, Smartphone, BarChart3 } from 'lucide-react';
import { saveStoreWishes } from '../components/StoreRequests';
import { toast } from 'sonner';
import { useAuth, isGuest } from '../helpers/useAuth';
import { takeReturn } from '../helpers/afterLogin';
import { trackReason } from '../helpers/track';
import { translateError } from '../lib/errorMessages';
import { Button } from '../components/Button';
import type { UserRole } from '../lib/supabase';
import logo from '../assets/logo.webp';

export function Register() {
  const { register, saveGuest, user, isLoading } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('client');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pendingRole, setPendingRole] = useState<UserRole | null>(null);
  const [menuHelp, setMenuHelp] = useState(true);
  const [chatbot, setChatbot] = useState(false);
  const isStore = role === 'restaurant_owner';

  // Quando o perfil carregar após o cadastro, redireciona para o lugar certo
  useEffect(() => {
    if (!isLoading && user && !isGuest(user) && pendingRole) {
      navigate(pendingRole === 'restaurant_owner' ? '/meu-restaurante' : takeReturn());
    }
  }, [user, isLoading, pendingRole, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) { toast.error('Senha deve ter pelo menos 6 caracteres'); return; }
    setLoading(true);
    try {
      // Já pediu sem cadastro neste aparelho: a conta nova fica com esses pedidos.
      if (role === 'client' && isGuest(user)) await saveGuest(email, password, { name: name.trim(), address: address.trim() });
      else await register(name, email, password, role, role === 'client' ? address.trim() : undefined);
      if (isStore) saveStoreWishes({ menuHelp, chatbot });
      setPendingRole(role);
      toast.success('Conta criada com sucesso!');
    } catch (err: any) {
      toast.error(err.message || 'Erro ao criar conta');
      trackReason('cadastro_erro', translateError(err));
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen relative flex items-center justify-center p-4 overflow-hidden bg-gradient-to-br from-[#6e0408] via-[#d90b12] to-[#e30613]">
      {/* Formas decorativas de fundo */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-32 -right-24 w-80 h-80 rounded-full bg-[#e8590c]/25 blur-3xl" />
        <div className="absolute -bottom-40 -left-28 w-96 h-96 rounded-full bg-[#ffd000]/20 blur-3xl" />
        <Zap size={140} className="absolute -bottom-8 -right-10 text-white/5 rotate-[18deg]" />
        <Zap size={100} className="absolute top-10 left-16 text-white/5 rotate-[-24deg]" />
      </div>

      <div className="relative w-full max-w-sm">
        <div className="flex flex-col items-center mb-6 animate-fade-in-up">
          <img src={logo} alt="PaPum" className="w-48 sm:w-56 h-auto object-contain drop-shadow-[0_8px_24px_rgba(0,0,0,0.35)] mb-3" />
          <p className="text-sm text-[#ffe48a] font-medium mt-0.5">Pediu, pá pum, chegou!</p>
        </div>

        <div className="bg-white rounded-3xl shadow-[0_24px_64px_rgba(60,10,10,0.35)] p-8 animate-scale-in border border-white/40">
          <h2 className="text-2xl font-black text-[#1a1a1a] mb-1">Criar conta</h2>
          <p className="text-sm text-[#e8590c] font-semibold mb-6">Floresta - PE</p>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Tipo de conta */}
            <div>
              <label className="block text-sm font-semibold text-[#333] mb-2">Tipo de conta</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRole('client')}
                  className={`flex flex-col items-center gap-1.5 p-3 rounded-xl border-2 transition-all text-sm font-medium ${
                    role === 'client'
                      ? 'border-[#d90b12] bg-[#fff3cc] text-[#d90b12] glow-brand'
                      : 'border-gray-200 text-[#777] hover:border-[#f2cf73]'
                  }`}
                >
                  <User size={20} />
                  Cliente
                </button>
                <button
                  type="button"
                  onClick={() => setRole('restaurant_owner')}
                  className={`flex flex-col items-center gap-1.5 p-3 rounded-xl border-2 transition-all text-sm font-medium ${
                    role === 'restaurant_owner'
                      ? 'border-[#d90b12] bg-[#fff3cc] text-[#d90b12] glow-brand'
                      : 'border-gray-200 text-[#777] hover:border-[#f2cf73]'
                  }`}
                >
                  <UtensilsCrossed size={20} />
                  Restaurante
                </button>
              </div>
            </div>

            {isStore && (
              <div className="rounded-2xl bg-gradient-to-br from-[#fff7dc] to-[#fff1e6] border border-[#f5dc9a] p-4 animate-fade-in">
                <p className="font-black text-[#1a1a1a] flex items-center gap-1.5"><Gift size={17} className="text-[#d90b12]" /> Venda pelo PaPum</p>
                <ul className="mt-2 space-y-1.5 text-[13px] text-[#444]">
                  <li className="flex gap-2"><Check size={15} className="text-[#1b7a3a] shrink-0 mt-0.5" /> <span><b>15 dias grátis</b> para testar com vendas reais</span></li>
                  <li className="flex gap-2"><Smartphone size={15} className="text-[#1b7a3a] shrink-0 mt-0.5" /> Pedidos com Pix e cartão, avisos no celular</li>
                  <li className="flex gap-2"><BarChart3 size={15} className="text-[#1b7a3a] shrink-0 mt-0.5" /> Relatórios, cupons e destaque para vender mais</li>
                </ul>
                <div className="mt-3 rounded-xl bg-white/80 border border-[#bfe0ff] p-2.5 text-[12px] text-[#33536e] leading-snug">
                  <b className="text-[#0b5cad]">Importante:</b> para receber os pagamentos (Pix e cartão) é preciso <b>conectar sua conta Mercado Pago</b> depois do cadastro. Não tem conta? Dá para criar grátis na hora.
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm font-semibold text-[#333] mb-1.5">
                {role === 'restaurant_owner' ? 'Seu nome' : 'Nome'}
              </label>
              <input
                value={name} onChange={e => setName(e.target.value)} placeholder="Seu nome completo" required
                className="w-full border-2 border-[#f0e6cf] rounded-xl px-4 py-3 text-sm outline-none focus:border-[#e8590c] focus:ring-4 focus:ring-[#e8590c]/12 transition-all"
              />
            </div>
            {role === 'client' && (
              <div>
                <label className="block text-sm font-semibold text-[#333] mb-1.5">Endereço de entrega</label>
                <input
                  value={address} onChange={e => setAddress(e.target.value)} placeholder="Rua, número, bairro..."
                  className="w-full border-2 border-[#f0e6cf] rounded-xl px-4 py-3 text-sm outline-none focus:border-[#e8590c] focus:ring-4 focus:ring-[#e8590c]/12 transition-all"
                />
                <p className="text-xs text-[#aaa] mt-1">Será usado automaticamente nos seus pedidos. Você pode alterá-lo depois.</p>
              </div>
            )}

            <div>
              <label className="block text-sm font-semibold text-[#333] mb-1.5">Email</label>
              <input
                type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="seu@email.com" required
                className="w-full border-2 border-[#f0e6cf] rounded-xl px-4 py-3 text-sm outline-none focus:border-[#e8590c] focus:ring-4 focus:ring-[#e8590c]/12 transition-all"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#333] mb-1.5">Senha</label>
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres" required
                  className="w-full border-2 border-[#f0e6cf] rounded-xl px-4 py-3 pr-11 text-sm outline-none focus:border-[#e8590c] focus:ring-4 focus:ring-[#e8590c]/12 transition-all"
                />
                <button type="button" onClick={() => setShowPw(!showPw)} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#aaa] hover:text-[#555]">
                  {showPw ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            {isStore && (
              <div className="space-y-2">
                <p className="text-sm font-semibold text-[#333]">Quer uma ajuda para começar?</p>
                <WishOption on={menuHelp} onToggle={() => setMenuHelp(v => !v)} icon={<LifeBuoy size={18} />}
                  title="Montar meu cardápio" tag="Grátis"
                  desc="Mande fotos do seu cardápio e o suporte cadastra seus produtos para você." />
                <WishOption on={chatbot} onToggle={() => setChatbot(v => !v)} icon={<Bot size={18} />}
                  title="Chatbot no WhatsApp" tag="+R$ 50/mês"
                  desc="Atendente com IA 24h: responde clientes e fecha pedidos na conversa. Você ativa em Configurações." />
                <p className="text-[11px] text-[#999]">Você decide isso depois de cadastrar a loja. Nada é cobrado agora.</p>
              </div>
            )}

            <Button type="submit" fullWidth loading={loading} size="lg">
              {role === 'restaurant_owner' ? 'Cadastrar como Restaurante' : 'Criar Conta'}
            </Button>
          </form>

          <p className="text-center text-sm text-[#777] mt-5">
            Já tem conta?{' '}
            <Link to="/login" className="text-[#d90b12] font-semibold hover:underline">Entrar</Link>
          </p>
        </div>

        <Link to="/restaurantes" className="block text-center text-sm text-[#ffe48a] hover:text-white font-medium mt-6 transition-colors">
          ← Continuar explorando sem entrar
        </Link>
      </div>
    </div>
  );
}

function WishOption({ on, onToggle, icon, title, tag, desc }: { on: boolean; onToggle: () => void; icon: React.ReactNode; title: string; tag: string; desc: string }) {
  return (
    <button type="button" onClick={onToggle} aria-pressed={on}
      className={`w-full flex items-start gap-3 p-3 rounded-xl border-2 text-left transition-all ${on ? 'border-[#d90b12] bg-[#fff8f0]' : 'border-gray-200 hover:border-[#f2cf73]'}`}>
      <span className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${on ? 'bg-[#d90b12] text-white' : 'bg-[#f5f3ef] text-[#d90b12]'}`}>{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-2 text-sm font-bold text-[#1a1a1a]">{title}
          <span className={`text-[10px] font-black rounded-full px-2 py-0.5 whitespace-nowrap ${tag === 'Grátis' ? 'bg-[#e6f6ea] text-[#1b7a3a]' : 'bg-[#fff1d6] text-[#d90b12]'}`}>{tag}</span>
        </span>
        <span className="block text-xs text-[#777] leading-snug mt-0.5">{desc}</span>
      </span>
      <span className={`mt-1 w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 ${on ? 'bg-[#d90b12] border-[#d90b12] text-white' : 'border-gray-300'}`}>{on && <Check size={13} />}</span>
    </button>
  );
}
