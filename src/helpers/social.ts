/** Só os dígitos do WhatsApp, com DDI 55 quando faltar. Vazio se não parecer um número válido. */
export function cleanWhatsapp(v?: string | null): string {
  let d = (v ?? '').replace(/\D/g, '');
  if (d.startsWith('0')) d = d.replace(/^0+/, '');
  if (d.length === 10 || d.length === 11) d = '55' + d;
  return d.length >= 12 && d.length <= 13 ? d : '';
}

/** "@loja", "loja" ou "instagram.com/loja/" → "loja". Vazio se inválido. */
export function cleanInstagram(v?: string | null): string {
  let s = (v ?? '').trim();
  const m = /instagram\.com\/([^/?#\s]+)/i.exec(s);
  if (m) s = m[1];
  s = s.replace(/^@+/, '').trim();
  return /^[A-Za-z0-9._]{1,30}$/.test(s) ? s : '';
}

export function whatsappLink(store: { name?: string; whatsapp?: string | null; phone?: string | null }): string | null {
  // Sem WhatsApp cadastrado, usa o telefone se for celular (11 dígitos com o 9).
  let n = cleanWhatsapp(store.whatsapp);
  if (!n) { const p = cleanWhatsapp(store.phone); if (/^55\d{2}9\d{8}$/.test(p)) n = p; }
  if (!n) return null;
  const text = encodeURIComponent(`Olá${store.name ? `, ${store.name}` : ''}! Vi sua loja no Pá Pum.`);
  return `https://wa.me/${n}?text=${text}`;
}

export function instagramLink(v?: string | null): string | null {
  const h = cleanInstagram(v);
  return h ? `https://instagram.com/${h}` : null;
}
