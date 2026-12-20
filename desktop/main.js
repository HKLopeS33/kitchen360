const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, powerSaveBlocker, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { printReceipt } = require('./print');
const { printRaw } = require('./raw');

const SITE = (!app.isPackaged && process.env.PAPUM_URL) || 'https://papumdelivery.com.br';
const ORIGIN = new URL(SITE).origin;
const HOME = `${SITE}/meu-restaurante`;
const ICON = path.join(__dirname, 'build', 'icon.png');
// Páginas de fora que precisam abrir aqui dentro: conectar o Mercado Pago e o WhatsApp.
const PARTNERS = ['mercadopago.com', 'mercadopago.com.br', 'mercadolibre.com', 'mercadolivre.com.br', 'facebook.com'];

let win = null, tray = null, quitting = false, retry = null;

// ── Configuração guardada neste computador ──
const FILE = () => path.join(app.getPath('userData'), 'impressao.json');
const DEFAULTS = { printer: '', auto: false, copies: 1, sideMargin: 2, paper: 'fit', autoSince: null, printed: {}, trayHint: false };
let conf = { ...DEFAULTS };
function loadConf() {
  try { conf = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(FILE(), 'utf8')) }; } catch { /* primeira vez */ }
}
function saveConf() {
  // Guarda só os pedidos impressos nos últimos 3 dias.
  const min = Date.now() - 3 * 86400000;
  conf.printed = Object.fromEntries(Object.entries(conf.printed).filter(([, t]) => t > min));
  fs.writeFileSync(FILE() + '.tmp', JSON.stringify(conf));
  fs.renameSync(FILE() + '.tmp', FILE()); // troca de uma vez: queda de energia não estraga o arquivo
}
const publicConf = () => ({
  printer: conf.printer, auto: conf.auto, copies: conf.copies, sideMargin: conf.sideMargin, paper: conf.paper, autoSince: conf.autoSince,
  autostart: app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin,
});

const isHttps = u => { try { return new URL(u).protocol === 'https:'; } catch { return false; } };
const isSite = u => { try { return new URL(u).origin === ORIGIN; } catch { return false; } };
const isPartner = u => {
  if (!isHttps(u)) return false;
  const h = new URL(u).hostname;
  return PARTNERS.some(d => h === d || h.endsWith('.' + d));
};
const openOutside = u => { if (/^(https?|mailto|tel):/i.test(u)) void shell.openExternal(u); };

// ── Ponte com o site ──
function handle(name, fn) {
  ipcMain.handle(`papum:${name}`, (e, arg) => {
    if (!win || e.sender !== win.webContents || e.senderFrame !== win.webContents.mainFrame || !isSite(e.senderFrame.url)) throw new Error('Origem não permitida');
    return fn(arg);
  });
}
const HIDE = /pdf|onenote|xps|\bfax\b/i; // impressoras de mentira abrem janela e travam a fila
async function listPrinters() {
  const list = await win.webContents.getPrintersAsync();
  return list.filter(p => !HIDE.test(p.name)).map(p => ({ name: p.name, label: p.displayName || p.name }));
}
let queue = Promise.resolve();
function registerBridge() {
  handle('settings', () => publicConf());
  handle('printers', listPrinters);
  handle('printed', ids => (Array.isArray(ids) ? ids : []).filter(id => conf.printed[id]));
  handle('save', async p => {
    if (!p || typeof p !== 'object') return publicConf();
    if (typeof p.printer === 'string' && (p.printer === '' || (await listPrinters()).some(x => x.name === p.printer))) conf.printer = p.printer;
    if (typeof p.auto === 'boolean') {
      // Ao ligar, vale dali em diante: não imprime os pedidos antigos.
      if (p.auto && !conf.auto) conf.autoSince = new Date().toISOString();
      conf.auto = p.auto;
    }
    if (Number.isInteger(p.copies) && p.copies >= 1 && p.copies <= 3) conf.copies = p.copies;
    if (Number.isInteger(p.sideMargin) && p.sideMargin >= 2 && p.sideMargin <= 8) conf.sideMargin = p.sideMargin;
    if (['fit', 'driver', 'raw'].includes(p.paper)) conf.paper = p.paper;
    if (typeof p.autostart === 'boolean') app.setLoginItemSettings({ openAtLogin: p.autostart, args: ['--hidden'] });
    saveConf();
    return publicConf();
  });
  handle('print', job => {
    const run = queue.then(async () => {
      if (!job || typeof job.html !== 'string' || job.html.length > 500000) return { ok: false, error: 'Comanda inválida.' };
      const id = typeof job.autoId === 'string' ? job.autoId : null;
      if (id && conf.printed[id]) return { ok: true, skipped: true };
      if (!conf.printer) return { ok: false, error: 'Escolha a impressora em Configurações.' };
      if (!(await listPrinters()).some(p => p.name === conf.printer)) return { ok: false, error: `A impressora "${conf.printer}" não foi encontrada neste computador.` };
      const r = conf.paper === 'raw'
        ? await printRaw(job.html, { printer: conf.printer, copies: conf.copies })
        : await printReceipt(job.html, { printer: conf.printer, copies: conf.copies, paper: conf.paper });
      if (r.ok && id) { conf.printed[id] = Date.now(); saveConf(); }
      return r;
    }).catch(err => { console.error(err); return { ok: false, error: 'Erro ao imprimir. Tente de novo.' }; });
    queue = run;
    return run;
  });
}

// ── Janela ──
function guard(contents) {
  contents.setWindowOpenHandler(({ url }) => {
    if (isPartner(url)) return { action: 'allow', overrideBrowserWindowOptions: { icon: ICON, autoHideMenuBar: true, webPreferences: { preload: undefined, sandbox: true } } };
    openOutside(url);
    return { action: 'deny' };
  });
  const nav = (e, url) => { if (!isSite(url) && !isPartner(url)) { e.preventDefault(); openOutside(url); } };
  contents.on('will-navigate', nav);
  contents.on('will-redirect', nav);
}
function show() { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 380, minHeight: 600, icon: ICON, title: 'PaPum', backgroundColor: '#f7f5f0',
    show: !process.argv.includes('--hidden'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false,
      backgroundThrottling: false, // minimizado continua recebendo e imprimindo
      autoplayPolicy: 'no-user-gesture-required', // campainha toca sem precisar clicar antes
      additionalArguments: [`--papum-origin=${ORIGIN}`, `--papum-version=${app.getVersion()}`],
    },
  });
  win.webContents.on('did-create-window', child => guard(child.webContents));
  guard(win.webContents);
  win.webContents.on('did-fail-load', (_e, code, _d, _u, isMain) => {
    if (!isMain || code === -3) return; // -3 = navegação trocada por outra
    void win.loadFile(path.join(__dirname, 'offline.html'));
    clearTimeout(retry);
    retry = setTimeout(() => { if (win) void win.loadURL(HOME).catch(() => {}); }, 10000);
  });
  win.webContents.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') setTimeout(() => { if (win) void win.loadURL(HOME).catch(() => {}); }, 2000); });
  win.on('close', e => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!conf.trayHint) {
      conf.trayHint = true; saveConf();
      tray.displayBalloon({ iconType: 'info', title: 'O PaPum continua aberto', content: 'Os pedidos seguem chegando e imprimindo. Para sair, clique com o botão direito neste ícone.' });
    }
  });
  void win.loadURL(HOME).catch(() => {});
}

function menus() {
  const go = p => { show(); void win.loadURL(SITE + p).catch(() => {}); };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'PaPum', submenu: [
      { label: 'Pedidos', click: () => go('/meu-restaurante') },
      { label: 'Impressora', click: () => go('/configuracoes#impressora') },
      { type: 'separator' },
      { label: 'Sair', click: () => { quitting = true; app.quit(); } },
    ] },
    { label: 'Editar', submenu: [{ role: 'cut', label: 'Recortar' }, { role: 'copy', label: 'Copiar' }, { role: 'paste', label: 'Colar' }, { role: 'selectAll', label: 'Selecionar tudo' }] },
    { label: 'Exibir', submenu: [
      { label: 'Voltar', accelerator: 'Alt+Left', click: () => win.webContents.navigationHistory.goBack() },
      { role: 'reload', label: 'Atualizar' },
      { role: 'zoomIn', label: 'Aumentar', accelerator: 'CmdOrCtrl+=' }, { role: 'zoomOut', label: 'Diminuir' }, { role: 'resetZoom', label: 'Tamanho normal' },
      { role: 'togglefullscreen', label: 'Tela cheia' },
    ] },
  ]));
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('PaPum');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir o PaPum', click: show },
    { label: 'Impressora', click: () => go('/configuracoes#impressora') },
    { type: 'separator' },
    { label: 'Sair', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', show);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.setAppUserModelId('br.com.papumdelivery.desktop');
  app.on('second-instance', show);
  app.on('before-quit', () => { quitting = true; });
  app.whenReady().then(() => {
    loadConf();
    const allowed = ['notifications', 'geolocation', 'clipboard-sanitized-write', 'fullscreen'];
    session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(allowed.includes(perm) && isSite(wc.getURL())));
    registerBridge();
    menus();
    createWindow();
    powerSaveBlocker.start('prevent-app-suspension'); // o computador não dorme com o PaPum aberto
  });
}
