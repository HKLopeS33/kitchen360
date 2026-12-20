// Impressão silenciosa da comanda de 80 mm: mede o conteúdo e usa papel do tamanho exato.
const { BrowserWindow, session } = require('electron');

const WIDTH = 80000; // mícrons
const PX = 25400 / 96;

/** Abre a comanda em uma janela escondida, sem internet e sem scripts da página. */
async function openReceipt(html) {
  const ses = session.fromPartition('comanda');
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !d.url.startsWith('data:') }));
  const win = new BrowserWindow({
    show: false, width: 500, height: 900,
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  await win.loadURL('data:text/html;charset=utf-8;base64,' + Buffer.from(html, 'utf8').toString('base64'));
  const px = await win.webContents.executeJavaScript('document.fonts.ready.then(() => Math.ceil(document.body.getBoundingClientRect().height))');
  // +1 mm: evita que o arredondamento jogue a última linha em outra folha.
  return { win, pageSize: { width: WIDTH, height: Math.max(40000, Math.ceil(px * PX) + 1000) } };
}

// paper 'driver': usa o papel configurado no Windows. Alguns drivers POS-80 genéricos
// não aceitam papel sob medida e soltam a folha em branco.
async function printReceipt(html, { printer, copies, paper }) {
  const { win, pageSize } = await openReceipt(html);
  try {
    return await new Promise(resolve => {
      const timer = setTimeout(() => resolve({ ok: false, error: 'A impressora não respondeu. Confira se está ligada.' }), 30000);
      win.webContents.print({
        silent: true, deviceName: printer, color: false, printBackground: false, copies,
        margins: { marginType: 'none' }, ...(paper === 'driver' ? {} : { pageSize }),
      }, (ok, reason) => {
        clearTimeout(timer);
        resolve(ok ? { ok: true } : { ok: false, error: `Não imprimiu. Confira a impressora "${printer}".${reason ? ` (${reason})` : ''}` });
      });
    });
  } finally { if (!win.isDestroyed()) win.destroy(); }
}

module.exports = { openReceipt, printReceipt };
