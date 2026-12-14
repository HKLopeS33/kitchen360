import React, { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Clock, MapPin, Phone, MessageCircle, AtSign, Image as ImageIcon, Store, Bike, Tag, Check, X, Star, Sparkles,
} from 'lucide-react';
import { cleanWhatsapp, cleanInstagram } from '../helpers/social';
import { toast } from 'sonner';
import { Button } from './Button';
import { ImageUpload } from './ImageUpload';
import { CATEGORIES, type Category } from '../lib/categories';
import type { Restaurant } from '../lib/supabase';

export type RestaurantDetails = {
  name: string; description: string; phone: string; address: string; city: string; state: string;
  open_time: string; close_time: string; image_url: string | null;
  category: Category; free_shipping: boolean; free_shipping_min?: number | null; promo_text: string | null;
  delivery_time_min: number; delivery_time_max: number;
  whatsapp?: string | null; instagram?: string | null;
  logo_url?: string | null; neighborhood?: string | null; tags?: string[] | null;
};

const input = 'w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all bg-white';
const DESC_MAX = 160;
const TAG_MAX = 5;

const TAG_SUGGESTIONS: Record<string, string[]> = {
  restaurante: ['Comida caseira', 'Marmitas', 'Self-service', 'Regional', 'Fitness', 'Churrasco'],
  pizzaria: ['Pizza tradicional', 'Borda recheada', 'Pizza doce', 'Forno a lenha', 'Calzone'],
  hamburgueria: ['Artesanal', 'Smash', 'Combos', 'Batata frita', 'Vegetariano'],
  lanchonete: ['Tapioca', 'Cuscuz', 'Pastel', 'Salgados', 'Sucos', 'Açaí'],
  mercado: ['Hortifruti', 'Bebidas', 'Limpeza', 'Padaria', 'Açougue'],
  distribuidora: ['Cerveja gelada', 'Água e gás', 'Destilados', 'Gelo', 'Refrigerantes'],
};

function Label({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex items-baseline justify-between gap-2 text-sm font-semibold text-[#333] mb-1.5">
      <span className="flex items-center gap-1">{children}</span>
      {hint && <span className="text-[11px] font-normal text-[#999]">{hint}</span>}
    </label>
  );
}

function Section({ n, title, desc, icon, children }: { n: number; title: string; desc: string; icon: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-[#eeebe4] bg-[#fcfbf8] p-4 sm:p-5 space-y-4">
      <header className="flex items-start gap-3">
        <span className="w-9 h-9 rounded-full bg-[#fff1d6] text-[#d90b12] flex items-center justify-center shrink-0">{icon}</span>
        <div>
          <h3 className="font-black text-[#1a1a1a] leading-tight"><span className="text-[#d90b12]">{n}.</span> {title}</h3>
          <p className="text-xs text-[#888]">{desc}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

const EMPTY = {
  name: '', description: '', phone: '', address: '', neighborhood: '', city: 'Floresta', state: 'PE',
  open_time: '08:00', close_time: '18:00', image_url: '', logo_url: '',
  category: 'restaurante' as Category,
  free_shipping: false, free_shipping_min: '', promo_text: '', delivery_time_min: 30, delivery_time_max: 50,
  whatsapp: '', instagram: '', tags: [] as string[],
};

/** Formulário com os dados do estabelecimento (cadastro e edição). */
export function RestaurantDetailsForm({ restaurant, onSubmit, submitLabel, submitDisabled, children }: {
  restaurant: Restaurant | null;
  onSubmit: (values: RestaurantDetails) => Promise<void>;
  submitLabel: string;
  submitDisabled?: boolean;
  /** Conteúdo extra antes do botão (ex.: aceite dos termos). */
  children?: ReactNode;
}) {
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [tagDraft, setTagDraft] = useState('');
  const set = <K extends keyof typeof EMPTY>(k: K, v: (typeof EMPTY)[K]) => setForm(f => ({ ...f, [k]: v }));
  const r = restaurant as (Restaurant & { logo_url?: string | null; neighborhood?: string | null; tags?: string[] | null }) | null;

  useEffect(() => {
    if (!r) return;
    setForm({
      name: r.name ?? '',
      description: r.description ?? '',
      phone: r.phone ?? '',
      address: r.address ?? '',
      neighborhood: r.neighborhood ?? '',
      city: r.city || 'Floresta',
      state: r.state || 'PE',
      open_time: (r.open_time ?? '08:00').slice(0, 5),
      close_time: (r.close_time ?? '18:00').slice(0, 5),
      image_url: r.image_url ?? '',
      logo_url: r.logo_url ?? '',
      category: (r.category as Category) ?? 'restaurante',
      free_shipping: r.free_shipping ?? false,
      free_shipping_min: Number(r.free_shipping_min) > 0 ? Number(r.free_shipping_min).toFixed(2).replace('.', ',') : '',
      promo_text: r.promo_text ?? '',
      delivery_time_min: r.delivery_time_min ?? 30,
      delivery_time_max: r.delivery_time_max ?? 50,
      whatsapp: r.whatsapp ?? '',
      instagram: r.instagram ? '@' + r.instagram : '',
      tags: Array.isArray(r.tags) ? r.tags : [],
    });
  }, [restaurant]);

  // Perfil completo: o que falta para a loja passar mais confiança.
  const checklist = useMemo(() => [
    { ok: !!form.image_url, label: 'Foto de capa' },
    { ok: !!form.logo_url, label: 'Logo' },
    { ok: form.description.trim().length >= 20, label: 'Descrição' },
    { ok: form.tags.length > 0, label: 'Especialidades' },
    { ok: !!form.address.trim() && !!form.neighborhood.trim(), label: 'Endereço e bairro' },
    { ok: !!cleanWhatsapp(form.whatsapp), label: 'WhatsApp' },
    { ok: !!cleanInstagram(form.instagram), label: 'Instagram' },
    { ok: !!form.phone.trim(), label: 'Telefone' },
  ], [form]);
  const pct = Math.round(checklist.filter(c => c.ok).length / checklist.length * 100);
  const missing = checklist.filter(c => !c.ok);

  function addTag(raw: string) {
    const t = raw.trim().replace(/\s+/g, ' ').slice(0, 24);
    if (!t) return;
    if (form.tags.some(x => x.toLowerCase() === t.toLowerCase())) { setTagDraft(''); return; }
    if (form.tags.length >= TAG_MAX) { toast.error(`No máximo ${TAG_MAX} especialidades.`); return; }
    set('tags', [...form.tags, t]); setTagDraft('');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const min = form.free_shipping ? Number(form.free_shipping_min.trim().replace(',', '.') || 0) : 0;
    if (!Number.isFinite(min) || min < 0 || min > 9999) { toast.error('Valor mínimo do frete grátis inválido.'); return; }
    if (Number(form.delivery_time_max) < Number(form.delivery_time_min)) { toast.error('O tempo máximo de entrega deve ser maior que o mínimo.'); return; }
    const wa = cleanWhatsapp(form.whatsapp), ig = cleanInstagram(form.instagram);
    if (form.whatsapp.trim() && !wa) { toast.error('WhatsApp inválido. Use DDD + número, ex.: (87) 99999-9999.'); return; }
    if (form.instagram.trim() && !ig) { toast.error('Instagram inválido. Use só o @ da loja, ex.: @minhaloja.'); return; }
    // Colunas novas: só envia se já existem no banco ou se houver valor (o cadastro continua salvando antes do SQL).
    const has = (k: string) => !!r && k in r;
    const opt = (k: string, v: unknown, filled: boolean) => (has(k) || filled ? { [k]: v } : {});
    setSaving(true);
    try {
      await onSubmit({
        name: form.name.trim(), description: form.description.trim(),
        phone: form.phone.trim(), address: form.address.trim(),
        city: form.city.trim().replace(/\s+/g, ' ') || 'Floresta', state: (form.state.trim() || 'PE').toUpperCase().slice(0, 2),
        open_time: form.open_time, close_time: form.close_time,
        image_url: form.image_url || null, category: form.category,
        free_shipping: form.free_shipping, promo_text: form.promo_text.trim() || null,
        ...opt('free_shipping_min', min > 0 ? Math.round(min * 100) / 100 : null, min > 0),
        delivery_time_min: Number(form.delivery_time_min) || 30,
        delivery_time_max: Number(form.delivery_time_max) || 50,
        ...opt('whatsapp', wa || null, !!wa),
        ...opt('instagram', ig || null, !!ig),
        ...opt('logo_url', form.logo_url || null, !!form.logo_url),
        ...opt('neighborhood', form.neighborhood.trim() || null, !!form.neighborhood.trim()),
        ...opt('tags', form.tags.length ? form.tags : null, form.tags.length > 0),
      } as RestaurantDetails);
    } finally {
      setSaving(false);
    }
  }

  const cat = CATEGORIES.find(c => c.id === form.category);
  const suggestions = (TAG_SUGGESTIONS[form.category] ?? []).filter(s => !form.tags.some(t => t.toLowerCase() === s.toLowerCase()));

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Prévia + perfil completo */}
      <div className="rounded-2xl overflow-hidden border border-[#eeebe4] bg-white">
        <div className="relative h-28 bg-[radial-gradient(circle_at_60%_45%,#a8461a_0%,#4a1d0c_55%,#1a0d07_100%)]">
          {form.image_url && <img src={form.image_url} alt="" className="w-full h-full object-cover" />}
          <span className="absolute top-2 left-2 text-[10px] font-bold uppercase tracking-wide bg-black/55 text-white rounded-full px-2 py-0.5">Prévia</span>
        </div>
        <div className="px-4 pb-3 -mt-8 flex items-start gap-3">
          <span className="w-16 h-16 rounded-2xl bg-white border-4 border-white shadow-md overflow-hidden flex items-center justify-center shrink-0">
            {form.logo_url ? <img src={form.logo_url} alt="" className="w-full h-full object-cover" />
              : cat ? <cat.icon size={26} className="text-[#d90b12]" /> : <Store size={26} className="text-[#d90b12]" />}
          </span>
          <div className="min-w-0 pt-9">
            <p className="font-black text-[#1a1a1a] truncate">{form.name || 'Nome da sua loja'}</p>
            <p className="text-xs text-[#888] truncate">
              {cat?.label} · {form.delivery_time_min}–{form.delivery_time_max} min{form.neighborhood ? ` · ${form.neighborhood}` : ''}
            </p>
          </div>
        </div>
        {form.tags.length > 0 && (
          <div className="px-4 -mt-1 pb-3 flex flex-wrap gap-1">
            {form.tags.map(t => <span key={t} className="text-[11px] font-semibold bg-[#fff7dc] text-[#7a5300] rounded-full px-2 py-0.5">{t}</span>)}
          </div>
        )}
        <div className="border-t border-[#f3f0ea] px-4 py-3 bg-[#fffdf7]">
          <div className="flex items-center justify-between text-sm font-bold text-[#1a1a1a]">
            <span className="flex items-center gap-1.5"><Sparkles size={15} className="text-[#e8590c]" /> Perfil {pct}% completo</span>
            {pct === 100 && <span className="text-xs text-[#1b7a3a] flex items-center gap-1"><Check size={13} /> Perfeito!</span>}
          </div>
          <div className="mt-2 h-2 rounded-full bg-[#f0ebe0] overflow-hidden">
            <div className="h-full rounded-full bg-gradient-to-r from-[#e8590c] to-[#d90b12] transition-all duration-500" style={{ width: `${pct}%` }} />
          </div>
          {missing.length > 0 && (
            <p className="mt-2 text-[11px] text-[#7a7a7a]">
              Falta: {missing.map(m => m.label).join(', ')}. Lojas com perfil completo passam mais confiança e vendem mais.
            </p>
          )}
        </div>
      </div>

      {/* 1. Identidade */}
      <Section n={1} title="Identidade da loja" desc="Como os clientes reconhecem você no app." icon={<Store size={17} />}>
        <div>
          <Label>Categoria *</Label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {CATEGORIES.map(c => {
              const Icon = c.icon;
              const active = form.category === c.id;
              return (
                <button key={c.id} type="button" onClick={() => set('category', c.id)}
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border-2 text-sm font-semibold transition-all ${
                    active ? 'border-[#d90b12] bg-[#fff3cc] text-[#d90b12]' : 'border-gray-200 bg-white text-[#666] hover:border-gray-300'}`}>
                  <Icon size={17} className={active ? 'text-[#d90b12]' : 'text-[#aaa]'} /> {c.label}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <Label>Nome do estabelecimento *</Label>
          <input className={input} value={form.name} onChange={e => set('name', e.target.value)} placeholder="Ex: Fit Grill Floresta" required maxLength={60} />
        </div>
        <div>
          <Label hint={`${form.description.length}/${DESC_MAX}`}>Descrição</Label>
          <textarea className={`${input} resize-none`} rows={3} maxLength={DESC_MAX} value={form.description}
            onChange={e => set('description', e.target.value)}
            placeholder="Conte o que tem de melhor. Ex.: Comida caseira feita na hora, marmitas a partir de R$ 15 e feijoada aos sábados." />
        </div>
        <div>
          <Label hint={`${form.tags.length}/${TAG_MAX}`}><Tag size={13} className="text-[#e8590c]" /> Especialidades</Label>
          <div className={`${input} flex flex-wrap items-center gap-1.5 py-2`}>
            {form.tags.map(t => (
              <span key={t} className="inline-flex items-center gap-1 text-xs font-semibold bg-[#fff7dc] text-[#7a5300] rounded-full pl-2.5 pr-1 py-1">
                {t}
                <button type="button" aria-label={`Remover ${t}`} onClick={() => set('tags', form.tags.filter(x => x !== t))} className="p-0.5 rounded-full hover:bg-black/10"><X size={11} /></button>
              </span>
            ))}
            {form.tags.length < TAG_MAX && (
              <input value={tagDraft} onChange={e => setTagDraft(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(tagDraft); } }}
                onBlur={() => addTag(tagDraft)}
                placeholder={form.tags.length ? 'Adicionar…' : 'Digite e aperte Enter'} className="flex-1 min-w-[120px] outline-none text-sm py-1 bg-transparent" />
            )}
          </div>
          {suggestions.length > 0 && form.tags.length < TAG_MAX && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {suggestions.map(s => (
                <button key={s} type="button" onClick={() => addTag(s)}
                  className="text-xs text-[#666] border border-dashed border-gray-300 rounded-full px-2.5 py-1 hover:border-[#d90b12] hover:text-[#d90b12]">+ {s}</button>
              ))}
            </div>
          )}
        </div>
      </Section>

      {/* 2. Fotos */}
      <Section n={2} title="Fotos" desc="Fotos bonitas são o que mais faz o cliente entrar na loja." icon={<ImageIcon size={17} />}>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <p className="text-xs font-bold text-[#555] mb-1">Capa</p>
            <ImageUpload currentUrl={form.image_url || null} onUpload={url => set('image_url', url)} onRemove={() => set('image_url', '')} folder="restaurantes" label={null} />
            <p className="text-[11px] text-[#999] mt-1">Foto do prato mais vendido ou da fachada, na horizontal.</p>
          </div>
          <div>
            <p className="text-xs font-bold text-[#555] mb-1">Logo</p>
            <ImageUpload currentUrl={form.logo_url || null} onUpload={url => set('logo_url', url)} onRemove={() => set('logo_url', '')} folder="logos" label={null} />
            <p className="text-[11px] text-[#999] mt-1">Quadrada, com fundo. Aparece no círculo sobre a capa.</p>
          </div>
        </div>
      </Section>

      {/* 3. Funcionamento e entrega */}
      <Section n={3} title="Funcionamento e entrega" desc="Horário, tempo de entrega e frete." icon={<Bike size={17} />}>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label><Clock size={13} className="text-[#e8590c]" /> Abre às</Label>
            <input type="time" className={input} value={form.open_time} onChange={e => set('open_time', e.target.value)} />
          </div>
          <div>
            <Label><Clock size={13} className="text-[#e8590c]" /> Fecha às</Label>
            <input type="time" className={input} value={form.close_time} onChange={e => set('close_time', e.target.value)} />
          </div>
        </div>
        <div>
          <Label hint="em minutos">Tempo de entrega</Label>
          <div className="flex items-center gap-2">
            <input type="number" min={5} max={240} className={input} value={form.delivery_time_min} aria-label="Tempo mínimo"
              onChange={e => set('delivery_time_min', Number(e.target.value))} />
            <span className="text-sm text-[#888]">a</span>
            <input type="number" min={5} max={240} className={input} value={form.delivery_time_max} aria-label="Tempo máximo"
              onChange={e => set('delivery_time_max', Number(e.target.value))} />
            <span className="text-sm text-[#888]">min</span>
          </div>
        </div>
        <button type="button" onClick={() => set('free_shipping', !form.free_shipping)}
          className={`w-full flex items-center gap-3 p-4 rounded-xl border-2 transition-all text-left ${
            form.free_shipping ? 'border-[#d90b12] bg-[#fff3cc]' : 'border-gray-200 hover:border-[#f2cf73] bg-white'}`}>
          <span className="text-xl">🛵</span>
          <div className="flex-1">
            <p className={`font-semibold text-sm ${form.free_shipping ? 'text-[#d90b12]' : 'text-[#333]'}`}>Frete grátis</p>
            <p className="text-xs text-[#888]">Exibe um selo de frete grátis nos cards da loja</p>
          </div>
          <span className={`w-11 h-6 rounded-full p-0.5 transition-colors ${form.free_shipping ? 'bg-[#d90b12]' : 'bg-gray-300'}`}>
            <span className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${form.free_shipping ? 'translate-x-5' : ''}`} />
          </span>
        </button>
        {form.free_shipping && (
          <div className="rounded-2xl bg-[#fff9e6] border border-[#f5dc9a] p-4 animate-fade-in">
            <label htmlFor="ship-min" className="block text-sm font-semibold text-[#333] mb-1.5">Valor mínimo para o frete grátis</label>
            <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-4 focus-within:border-[#d90b12]">
              <span className="text-sm text-[#888]">R$</span>
              <input id="ship-min" value={form.free_shipping_min} inputMode="decimal" placeholder="20,00"
                onChange={e => set('free_shipping_min', e.target.value.replace(/[^0-9.,]/g, ''))}
                className="flex-1 min-w-0 py-3 text-sm outline-none bg-transparent" />
            </div>
            <p className="text-xs text-[#7a5300] mt-2">
              {Number(form.free_shipping_min.replace(',', '.')) > 0
                ? <>O cliente vê: <b>"Atinja R$ {Number(form.free_shipping_min.replace(',', '.')).toFixed(2).replace('.', ',')} e ganhe frete grátis"</b>.</>
                : 'Em branco: frete grátis em todos os pedidos.'}
            </p>
          </div>
        )}
        <div>
          <Label hint="opcional">🔥 Texto de promoção</Label>
          <input className={input} value={form.promo_text} onChange={e => set('promo_text', e.target.value)} maxLength={40} placeholder="Ex: 20% OFF hoje, 2 por 1..." />
        </div>
      </Section>

      {/* 4. Localização */}
      <Section n={4} title="Localização" desc="A loja aparece só para clientes dessa cidade, e só eles podem pedir." icon={<MapPin size={17} />}>
        <div className="grid grid-cols-[1fr_88px] gap-2">
          <div>
            <Label>Cidade *</Label>
            <input className={input} value={form.city} onChange={e => set('city', e.target.value)} placeholder="Floresta" required />
          </div>
          <div>
            <Label>UF *</Label>
            <input className={`${input} uppercase`} value={form.state} onChange={e => set('state', e.target.value.toUpperCase().slice(0, 2))} placeholder="PE" required maxLength={2} />
          </div>
        </div>
        <div className="grid sm:grid-cols-[1fr_200px] gap-3">
          <div>
            <Label>Endereço</Label>
            <input className={input} value={form.address} onChange={e => set('address', e.target.value)} placeholder="Rua e número" />
          </div>
          <div>
            <Label>Bairro</Label>
            <input className={input} value={form.neighborhood} onChange={e => set('neighborhood', e.target.value)} placeholder="Ex: Centro" maxLength={40} />
          </div>
        </div>
      </Section>

      {/* 5. Contato */}
      <Section n={5} title="Contato e redes sociais" desc="WhatsApp e Instagram viram botões na página da loja." icon={<MessageCircle size={17} />}>
        <div>
          <Label><Phone size={13} className="text-[#e8590c]" /> Telefone</Label>
          <input className={input} value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="(87) 99999-9999" inputMode="tel" />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <Label><MessageCircle size={13} className="text-[#1b7a3a]" /> WhatsApp da loja</Label>
            <input className={input} value={form.whatsapp} onChange={e => set('whatsapp', e.target.value)} placeholder="(87) 99999-9999" inputMode="tel" />
          </div>
          <div>
            <Label><AtSign size={13} className="text-[#c13584]" /> Instagram</Label>
            <input className={input} value={form.instagram} onChange={e => set('instagram', e.target.value)} placeholder="@minhaloja" autoCapitalize="none" autoCorrect="off" />
          </div>
        </div>
        <p className="text-[11px] text-[#888] flex items-center gap-1"><Star size={11} className="text-[#ffb800]" /> Use aqui o mesmo número que você vai conectar ao chatbot.</p>
      </Section>

      {children}

      <div className="sticky bottom-3 z-10">
        <Button type="submit" fullWidth loading={saving} size="lg" disabled={submitDisabled}>{submitLabel}</Button>
      </div>
    </form>
  );
}
