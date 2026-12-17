import { useEffect } from 'react';
import { desktop } from './desktop';

/** No computador da loja, com os pedidos na tela, o Windows não apaga a tela nem dorme por inatividade. */
export function useKeepAwake() {
  useEffect(() => {
    if (desktop() || !navigator.wakeLock || !window.matchMedia('(pointer: fine) and (min-width: 900px)').matches) return;
    let lock: WakeLockSentinel | null = null, gone = false;
    const wake = async () => {
      if (gone || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try { lock = await navigator.wakeLock.request('screen'); if (gone) void lock.release(); } catch { /* economia de energia */ }
    };
    void wake();
    document.addEventListener('visibilitychange', wake);
    return () => { gone = true; document.removeEventListener('visibilitychange', wake); void lock?.release().catch(() => {}); };
  }, []);
}
