/* PDF simples (texto, linhas e faixas) em A4, sem biblioteca: uma lib de PDF pesaria
   centenas de KB no aplicativo de todos os clientes. Fonte Helvetica, com acentos do português. */

const W = 595, H = 842;
export const PDF_MARGIN = 48;

/** Largura dos caracteres usados em valores (Helvetica). Só o alinhamento à direita depende disso. */
const width = (s: string, size: number, bold: boolean) =>
  [...s].reduce((n, c) => n + (c === 'R' ? 722 : c === ' ' || c === ',' || c === '.' ? 278 : c === '-' ? 333 : c === 'x' && !bold ? 500 : 556), 0) * size / 1000;

/** Texto → bytes do PDF (Latin-1). O que a fonte não tem, como emoji, sai. */
const esc = (s: string) => s.normalize('NFC').replace(/[–—]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
  .replace(/[^\x20-\x7e\xa0-\xff]/g, '').replace(/[\\()]/g, '\\$&');

const rgb = (hex: string) => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');

export class SimplePdf {
  private pages: string[][] = [[]];
  /** Distância do topo da página atual. */
  y = PDF_MARGIN;
  private put(s: string) { this.pages[this.pages.length - 1].push(s); }

  /** Garante espaço para o próximo bloco; senão, abre outra página. */
  room(h: number) { if (this.y + h > H - PDF_MARGIN) { this.pages.push([]); this.y = PDF_MARGIN; } }
  text(s: string, x: number, o: { size?: number; bold?: boolean; color?: string; right?: boolean } = {}) {
    const { size = 11, bold = false, color = '#1a1a1a', right = false } = o;
    const left = right ? x - width(s, size, bold) : x;
    this.put(`BT /${bold ? 'B' : 'F'} ${size} Tf ${rgb(color)} rg ${left.toFixed(2)} ${(H - this.y).toFixed(2)} Td (${esc(s)}) Tj ET`);
  }
  line(color = '#dddddd') { this.put(`${rgb(color)} RG 0.8 w ${PDF_MARGIN} ${H - this.y} m ${W - PDF_MARGIN} ${H - this.y} l S`); }
  box(h: number, color: string) { this.put(`${rgb(color)} rg ${PDF_MARGIN} ${H - this.y - h} ${W - 2 * PDF_MARGIN} ${h} re f`); }

  blob() {
    const n = this.pages.length;
    const objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      `<< /Type /Pages /Count ${n} /Kids [${this.pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
      ...this.pages.flatMap((p, i) => {
        const body = p.join('\n');
        return [
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F 3 0 R /B 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
          `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
        ];
      }),
    ];
    let out = '%PDF-1.4\n';
    const at = objs.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(p => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return new Blob([Uint8Array.from(out, c => c.charCodeAt(0))], { type: 'application/pdf' });
  }
}
export const PDF_RIGHT = W - PDF_MARGIN;
