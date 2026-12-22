import { useEffect, useState } from 'react';
import { reloadNow, reloadWait } from '../helpers/reloadOnce';

const SLOW_MS = 8_000;
const STUCK_MS = 25_000;

/** Tela de carregamento (nunca deixar a página vazia). Igual à abertura do index.html.
 *  Se demorar, explica o motivo; se travar com internet, recarrega sozinha. */
export function AppLoading() {
  const [slow, setSlow] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    const net = () => setOnline(navigator.onLine);
    window.addEventListener('online', net);
    window.addEventListener('offline', net);
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => { clearTimeout(t); window.removeEventListener('online', net); window.removeEventListener('offline', net); };
  }, []);

  useEffect(() => {
    if (!online) return;
    const t = setTimeout(reloadNow, Math.max(STUCK_MS, reloadWait()));
    return () => clearTimeout(t);
  }, [online]);

  return (
    <div role="status" className="min-h-screen bg-[#f7f5f0] flex flex-col items-center justify-center gap-5 px-6 text-center">
      <img src="/icons/icon-192.png" alt="PaPum" width={96} height={96} className="rounded-3xl" />
      <div className="w-7 h-7 border-[3px] border-[#d90b12] border-t-transparent rounded-full animate-spin" />
      <p className="text-sm text-[#5e5e5e] max-w-xs">
        {!online ? 'Sem internet. O PaPum abre sozinho quando a conexão voltar.'
          : slow ? 'A conexão está lenta. Ainda tentando…' : 'Carregando…'}
      </p>
      {(slow || !online) && (
        <button onClick={() => window.location.reload()}
          className="h-11 px-6 rounded-2xl bg-[#d90b12] text-white font-bold hover:bg-[#b8070d]">Atualizar</button>
      )}
    </div>
  );
}
