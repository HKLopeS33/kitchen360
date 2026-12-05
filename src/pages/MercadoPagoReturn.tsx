import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import { useAuth } from '../helpers/useAuth';

/** Chama a função direto (sem esperar o login carregar), com tempo limite. */
async function finishConnection(code: string, state: string): Promise<{ connected?: boolean; error?: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25_000);
  try {
    const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/mp-connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify({ action: 'finish', code, state }),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok && !data?.error) return { error: 'O servidor não respondeu direito. Tente conectar de novo.' };
    return data;
  } catch {
    return { error: 'A conexão demorou demais. Verifique a internet e tente conectar de novo pelo app.' };
  } finally {
    clearTimeout(timer);
  }
}

/** Volta do Mercado Pago depois que a loja autoriza o Pá Pum. */
export function MercadoPagoReturn() {
  const [params] = useSearchParams();
  const { user } = useAuth();
  const [state, setState] = useState<'working' | 'done' | 'error'>('working');
  const [message, setMessage] = useState('');
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current) return;
    const code = params.get('code');
    const st = params.get('state');
    if (params.get('error') || !code || !st) {
      setState('error');
      setMessage('A conexão foi cancelada no Mercado Pago.');
      return;
    }
    // Não exige login: no app instalado esta página costuma abrir no navegador
    // do celular, onde a loja não está logada (a função confere pelo "state").
    sent.current = true;
    finishConnection(code, st)
      .then((data) => {
        if (data?.error || !data?.connected) {
          setState('error');
          setMessage(data?.error ?? 'Não foi possível concluir a conexão. Tente de novo.');
        } else {
          setState('done');
        }
      });
  }, [params]);

  return (
    <div className="min-h-screen bg-[#f7f5f0] flex items-center justify-center px-4">
      <div className="w-full max-w-sm bg-white rounded-3xl shadow-[0_2px_16px_rgba(40,20,10,0.08)] p-8 text-center flex flex-col items-center gap-3">
        {state === 'working' && (
          <>
            <Loader2 size={32} className="animate-spin text-[#e8590c]" />
            <p className="text-sm text-[#3d3d3d]">Concluindo a conexão com o Mercado Pago...</p>
          </>
        )}
        {state === 'done' && (
          <>
            <div className="w-14 h-14 rounded-full bg-[#e6f6ea] flex items-center justify-center">
              <CheckCircle2 size={28} className="text-[#1b7a3a]" />
            </div>
            <h1 className="text-lg font-black text-[#1a1a1a]">Mercado Pago conectado!</h1>
            <p className="text-sm text-[#5e5e5e]">Seus clientes já podem pagar por Pix e cartão. O dinheiro cai direto na sua conta.</p>
            {!user && (
              <p className="text-xs text-[#5e5e5e] bg-[#fff9e6] rounded-xl px-3 py-2">
                Se você conectou pelo app instalado, pode fechar esta página e voltar ao app.
              </p>
            )}
            <Link to="/configuracoes" className="mt-2 h-11 px-6 rounded-full bg-[#d90b12] text-white text-sm font-bold flex items-center">
              Voltar às configurações
            </Link>
          </>
        )}
        {state === 'error' && (
          <>
            <AlertTriangle size={30} className="text-orange-500" />
            <p className="text-sm text-[#3d3d3d]">{message}</p>
            <Link to="/configuracoes" className="mt-2 h-11 px-6 rounded-full bg-[#d90b12] text-white text-sm font-bold flex items-center">
              Voltar às configurações
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
