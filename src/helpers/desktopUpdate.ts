/* Programa de Windows: fica aberto por dias, então se atualiza sozinho.
   Sem isto, a versão nova do site só apareceria na segunda vez que o programa abrisse. */
const START_MS = 30_000;          // abrindo agora: troca na hora
const IDLE_MS = 60_000;           // em uso: espera 1 minuto sem ninguém mexer
const CHECK_MS = 10 * 60_000;

export function keepDesktopUpdated() {
  const sw = navigator.serviceWorker;
  if (!sw) return;
  const opened = Date.now();
  let used = 0, reloading = false;
  for (const e of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(e, () => { used = Date.now(); }, { passive: true, capture: true });

  const reloadWhenIdle = () => {
    if (reloading) return;
    const starting = !used && Date.now() - opened < START_MS;
    const typing = !!document.activeElement?.matches('input:not([type=checkbox]), textarea, select');
    if (starting || (!typing && Date.now() - Math.max(used, opened) > IDLE_MS)) { reloading = true; window.location.reload(); }
    else setTimeout(reloadWhenIdle, 5000);
  };
  let had = !!sw.controller; // na primeira instalação não há versão antiga para trocar
  sw.addEventListener('controllerchange', () => { if (had) reloadWhenIdle(); had = true; });
  setInterval(() => { void sw.getRegistration().then(r => r?.update()).catch(() => {}); }, CHECK_MS);
}
