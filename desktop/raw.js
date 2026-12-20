// Impressão direta em impressora térmica (ESC/POS): a comanda vira uma imagem preto e branco
// e vai crua para a fila do Windows, sem passar pelo driver gráfico.
// Serve para impressoras genéricas de 80 mm cujo driver solta o papel em branco.
const { BrowserWindow, session } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DOTS_PER_MM = 8;              // 203 dpi
const MAX_DOTS = 576;               // 72 mm, a área que a cabeça de 80 mm imprime
const ZOOM = DOTS_PER_MM / (96 / 25.4);
const VIEW_H = 800;                 // altura de cada pedaço capturado (pixels da impressora)
const wait = ms => new Promise(r => setTimeout(r, ms));

/** Desenha a comanda e devolve { width, height, bits } com 1 = ponto preto. */
async function rasterize(html) {
  const ses = session.fromPartition('comanda-raw');
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !d.url.startsWith('data:') }));
  const win = new BrowserWindow({
    show: false, width: 640, height: VIEW_H, useContentSize: true,
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, offscreen: true },
  });
  try {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    await win.loadURL('data:text/html;charset=utf-8;base64,' + Buffer.from(html, 'utf8').toString('base64'));
    win.webContents.setZoomFactor(ZOOM);
    await wait(150);
    const box = await win.webContents.executeJavaScript(
      'document.fonts.ready.then(() => { document.documentElement.style.overflow = "hidden"; const b = document.body.getBoundingClientRect(); return [b.width, document.documentElement.scrollHeight]; })');
    const width = Math.min(MAX_DOTS, Math.ceil(box[0] * ZOOM / 8) * 8);
    const height = Math.ceil(box[1] * ZOOM);
    const bpr = width / 8;
    const bits = Buffer.alloc(bpr * height);
    for (let y = 0; y < height; y += VIEW_H) {
      const sy = await win.webContents.executeJavaScript(`(window.scrollTo(0, ${y / ZOOM}), window.scrollY)`);
      win.webContents.invalidate();
      await wait(120);
      const img = await win.webContents.capturePage();
      const { width: iw, height: ih } = img.getSize();
      const px = img.toBitmap(); // BGRA
      const off = y - Math.round(sy * ZOOM);
      for (let row = y; row < Math.min(y + VIEW_H, height); row++) {
        const iy = row - y + off;
        if (iy < 0 || iy >= ih) continue;
        for (let x = 0; x < width && x < iw; x++) {
          const i = (iy * iw + x) * 4;
          const lum = 0.114 * px[i] + 0.587 * px[i + 1] + 0.299 * px[i + 2];
          if (lum < 150) bits[row * bpr + (x >> 3)] |= 0x80 >> (x & 7);
        }
      }
    }
    return { width, height, bits };
  } finally { if (!win.isDestroyed()) win.destroy(); }
}

/** Comandos ESC/POS: imagem em faixas, avanço e corte. */
function escpos({ width, height, bits }, copies) {
  const bpr = width / 8, parts = [];
  for (let c = 0; c < copies; c++) {
    parts.push(Buffer.from([0x1b, 0x40])); // inicia
    for (let y = 0; y < height; y += 255) {
      const h = Math.min(255, height - y);
      parts.push(Buffer.from([0x1d, 0x76, 0x30, 0, bpr & 255, bpr >> 8, h & 255, h >> 8]));
      parts.push(bits.subarray(y * bpr, (y + h) * bpr));
    }
    parts.push(Buffer.from([0x1b, 0x64, 4, 0x1d, 0x56, 0x42, 0])); // avança 4 linhas e corta
  }
  return Buffer.concat(parts);
}

// Manda os bytes crus para a fila da impressora (winspool, tipo RAW).
const PS = String.raw`param([string]$Printer, [string]$Data)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class PaPumRaw {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public class DOCINFO { public string pDocName; public string pOutputFile; public string pDataType; }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool OpenPrinter(string n, out IntPtr h, IntPtr d);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] public static extern int StartDocPrinter(IntPtr h, int level, DOCINFO di);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool WritePrinter(IntPtr h, byte[] b, int n, out int w);
  public static void Send(string printer, byte[] data) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) throw new Exception("Impressora não encontrada.");
    try {
      if (StartDocPrinter(h, 1, new DOCINFO { pDocName = "Comanda PaPum", pDataType = "RAW" }) == 0) throw new Exception("A impressora recusou o pedido.");
      StartPagePrinter(h); int w;
      bool ok = WritePrinter(h, data, data.Length, out w);
      EndPagePrinter(h); EndDocPrinter(h);
      if (!ok || w != data.Length) throw new Exception("A impressora não recebeu tudo.");
    } finally { ClosePrinter(h); }
  }
}
'@
[PaPumRaw]::Send($Printer, [IO.File]::ReadAllBytes($Data))
`;

function sendRaw(printer, data) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'papum-'));
  const script = path.join(dir, 'raw.ps1'), file = path.join(dir, 'comanda.bin');
  fs.writeFileSync(script, '\ufeff' + PS, 'utf8');
  fs.writeFileSync(file, data);
  return new Promise(resolve => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Printer', printer, '-Data', file],
      { windowsHide: true, timeout: 30000 }, (err, _out, stderr) => {
        fs.rmSync(dir, { recursive: true, force: true });
        if (!err) return resolve({ ok: true });
        console.error('impressão direta falhou', String(stderr || err.message).slice(0, 300));
        resolve({ ok: false, error: `Não imprimiu na "${printer}". Confira se está ligada, com papel e com o cabo USB conectado.` });
      });
  });
}

async function printRaw(html, { printer, copies }) {
  try {
    return await sendRaw(printer, escpos(await rasterize(html), Math.max(1, copies || 1)));
  } catch (e) {
    console.error(e);
    return { ok: false, error: 'Erro ao preparar a comanda para a impressora térmica.' };
  }
}

module.exports = { printRaw, rasterize, escpos };
