import React, { useEffect, useState, type ReactNode } from 'react';
import { Clock, MapPin, Phone, MessageCircle, AtSign } from 'lucide-react';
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
};

function InputField({ label, ...props }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label className="block text-sm font-semibold text-[#333] mb-1.5">{label}</label>
      <input {...props}
        className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all"
      />
    </div>
  );
}

const EMPTY = {
  name: '', description: '', phone: '', address: '', city: 'Floresta', state: 'PE',
  open_time: '08:00', close_time: '18:00', image_url: '',
  category: 'restaurante' as Category,
  free_shipping: false, free_shipping_min: '', promo_text: '', delivery_time_min: 30, delivery_time_max: 50,
  whatsapp: '', instagram: '',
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

  useEffect(() => {
    if (!restaurant) return;
    setForm({
      name: restaurant.name ?? '',
      description: restaurant.description ?? '',
      phone: restaurant.phone ?? '',
      address: restaurant.address ?? '',
      city: restaurant.city || 'Floresta',
      state: restaurant.state || 'PE',
      open_time: (restaurant.open_time ?? '08:00').slice(0, 5),
      close_time: (restaurant.close_time ?? '18:00').slice(0, 5),
      image_url: restaurant.image_url ?? '',
      category: (restaurant.category as Category) ?? 'restaurante',
      free_shipping: restaurant.free_shipping ?? false,
      free_shipping_min: Number(restaurant.free_shipping_min) > 0 ? Number(restaurant.free_shipping_min).toFixed(2).replace('.', ',') : '',
      promo_text: restaurant.promo_text ?? '',
      delivery_time_min: restaurant.delivery_time_min ?? 30,
      delivery_time_max: restaurant.delivery_time_max ?? 50,
      whatsapp: restaurant.whatsapp ?? '',
      instagram: restaurant.instagram ? '@' + restaurant.instagram : '',
    });
  }, [restaurant]);

  const field = (key: 'name' | 'description') => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, [key]: e.target.value })),
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const min = form.free_shipping ? Number(form.free_shipping_min.trim().replace(',', '.') || 0) : 0;
    if (!Number.isFinite(min) || min < 0 || min > 9999) { toast.error('Valor mínimo do frete grátis inválido.'); return; }
    const wa = cleanWhatsapp(form.whatsapp), ig = cleanInstagram(form.instagram);
    if (form.whatsapp.trim() && !wa) { toast.error('WhatsApp inválido. Use DDD + número, ex.: (87) 99999-9999.'); return; }
    if (form.instagram.trim() && !ig) { toast.error('Instagram inválido. Use só o @ da loja, ex.: @minhaloja.'); return; }
    // Antes do SQL das redes sociais, só envia se houver valor (para o cadastro continuar salvando).
    const social = restaurant && 'whatsapp' in restaurant ? { whatsapp: wa || null, instagram: ig || null }
      : { ...(wa ? { whatsapp: wa } : {}), ...(ig ? { instagram: ig } : {}) };
    setSaving(true);
    try {
      await onSubmit({
        name: form.name.trim(), description: form.description.trim(),
        phone: form.phone.trim(), address: form.address.trim(),
        city: form.city.trim().replace(/\s+/g, ' ') || 'Floresta', state: (form.state.trim() || 'PE').toUpperCase().slice(0, 2),
        open_time: form.open_time, close_time: form.close_time,
        image_url: form.image_url || null, category: form.category,
        free_shipping: form.free_shipping, promo_text: form.promo_text.trim() || null,
        // Só envia quando há valor ou a coluna já existe (antes do SQL o cadastro continua salvando).
        ...(min > 0 || (restaurant && 'free_shipping_min' in restaurant) ? { free_shipping_min: min > 0 ? Math.round(min * 100) / 100 : null } : {}),
        delivery_time_min: Number(form.delivery_time_min) || 30,
        delivery_time_max: Number(form.delivery_time_max) || 50,
        ...social,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-[#333] mb-2">Categoria *</label>
                <div className="grid grid-cols-2 gap-2">
                  {CATEGORIES.map(c => {
                    const Icon = c.icon;
                    const active = form.category === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setForm(f => ({ ...f, category: c.id }))}
                        className={`flex items-center gap-2 px-3 py-3 rounded-xl border-2 text-sm font-semibold transition-all ${
                          active
                            ? 'border-[#d90b12] bg-[#fff3cc] text-[#d90b12]'
                            : 'border-gray-200 bg-white text-[#666] hover:border-gray-300'
                        }`}
                      >
                        <Icon size={17} className={active ? 'text-[#d90b12]' : 'text-[#aaa]'} />
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <InputField label="Nome do estabelecimento *" placeholder="Ex: Fit Grill Floresta" {...field('name')} required />
              <InputField label="Descrição" placeholder="Uma breve descrição" {...field('description')} />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-semibold text-[#333] mb-1.5 flex items-center gap-1"><Clock size={13} className="text-[#e8590c]" /> Abre às</label>
                  <input type="time" value={form.open_time} onChange={e => setForm(f => ({ ...f, open_time: e.target.value }))}
                    className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all" />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-[#333] mb-1.5 flex items-center gap-1"><Clock size={13} className="text-[#e8590c]" /> Fecha às</label>
                  <input type="time" value={form.close_time} onChange={e => setForm(f => ({ ...f, close_time: e.target.value }))}
                    className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-semibold text-[#333] mb-1.5">⏱ Entrega mín. (min)</label>
                  <input type="number" min={5} value={form.delivery_time_min}
                    onChange={e => setForm(f => ({ ...f, delivery_time_min: Number(e.target.value) }))}
                    className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all" />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-[#333] mb-1.5">⏱ Entrega máx. (min)</label>
                  <input type="number" min={5} value={form.delivery_time_max}
                    onChange={e => setForm(f => ({ ...f, delivery_time_max: Number(e.target.value) }))}
                    className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#333] mb-1.5">🔥 Texto de promoção (opcional)</label>
                <input value={form.promo_text} onChange={e => setForm(f => ({ ...f, promo_text: e.target.value }))} placeholder="Ex: 20% OFF hoje, 2 por 1..."
                  className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all" />
              </div>
              <button
                type="button"
                onClick={() => setForm(f => ({ ...f, free_shipping: !f.free_shipping }))}
                className={`w-full flex items-center gap-3 p-4 rounded-xl border-2 transition-all text-left ${
                  form.free_shipping ? 'border-[#d90b12] bg-[#fff3cc] glow-brand' : 'border-gray-200 hover:border-[#f2cf73] bg-white'
                }`}
              >
                <span className="text-xl">🛵</span>
                <div className="flex-1">
                  <p className={`font-semibold text-sm ${form.free_shipping ? 'text-[#d90b12]' : 'text-[#333]'}`}>Frete grátis</p>
                  <p className="text-xs text-[#888]">Exibe um selo de frete grátis nos cards do estabelecimento</p>
                </div>
                <div className={`w-4 h-4 rounded-full border-2 shrink-0 ${form.free_shipping ? 'border-[#d90b12] bg-[#d90b12]' : 'border-gray-300'}`} />
              </button>
              {form.free_shipping && (
                <div className="rounded-2xl bg-[#fff9e6] border border-[#f5dc9a] p-4 animate-fade-in">
                  <label htmlFor="ship-min" className="block text-sm font-semibold text-[#333] mb-1.5">Valor mínimo para o frete grátis</label>
                  <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-4 focus-within:border-[#d90b12]">
                    <span className="text-sm text-[#888]">R$</span>
                    <input id="ship-min" value={form.free_shipping_min} inputMode="decimal" placeholder="20,00"
                      onChange={e => setForm(f => ({ ...f, free_shipping_min: e.target.value.replace(/[^0-9.,]/g, '') }))}
                      className="flex-1 min-w-0 py-3 text-sm outline-none bg-transparent" />
                  </div>
                  <p className="text-xs text-[#7a5300] mt-2">
                    {Number(form.free_shipping_min.replace(',', '.')) > 0
                      ? <>O cliente vê: <b>"Atinja R$ {Number(form.free_shipping_min.replace(',', '.')).toFixed(2).replace('.', ',')} e ganhe frete grátis"</b>.</>
                      : 'Em branco: frete grátis em todos os pedidos.'}
                  </p>
                </div>
              )}
              <div className="grid grid-cols-[1fr_88px] gap-2">
                <div>
                  <label className="block text-sm font-semibold text-[#333] mb-1.5 flex items-center gap-1"><MapPin size={13} className="text-[#e8590c]" /> Cidade *</label>
                  <input value={form.city} onChange={e => setForm(f => ({ ...f, city: e.target.value }))} placeholder="Floresta" required
                    className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all" />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-[#333] mb-1.5">UF *</label>
                  <input value={form.state} onChange={e => setForm(f => ({ ...f, state: e.target.value.toUpperCase().slice(0, 2) }))} placeholder="PE" required maxLength={2}
                    className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm uppercase outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all" />
                </div>
              </div>
              <p className="-mt-2 text-[11px] text-[#888]">A loja aparece só para clientes dessa cidade, e só eles podem fazer pedidos.</p>
              <div>
                <label className="block text-sm font-semibold text-[#333] mb-1.5 flex items-center gap-1"><MapPin size={13} className="text-[#e8590c]" /> Endereço</label>
                <input value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} placeholder="Rua, número, bairro"
                  className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all" />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#333] mb-1.5 flex items-center gap-1"><Phone size={13} className="text-[#e8590c]" /> Telefone / WhatsApp</label>
                <input value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} placeholder="(87) 99999-9999"
                  className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all" />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-semibold text-[#333] mb-1.5 flex items-center gap-1"><MessageCircle size={13} className="text-[#1b7a3a]" /> WhatsApp da loja</label>
                  <input value={form.whatsapp} onChange={e => setForm(f => ({ ...f, whatsapp: e.target.value }))} placeholder="(87) 99999-9999" inputMode="tel"
                    className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all" />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-[#333] mb-1.5 flex items-center gap-1"><AtSign size={13} className="text-[#c13584]" /> Instagram</label>
                  <input value={form.instagram} onChange={e => setForm(f => ({ ...f, instagram: e.target.value }))} placeholder="@minhaloja" autoCapitalize="none" autoCorrect="off"
                    className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#d90b12] focus:ring-2 focus:ring-[#d90b12]/10 transition-all" />
                </div>
              </div>
              <p className="-mt-2 text-[11px] text-[#888]">Aparecem como botões na página da loja. Opcional.</p>
              <ImageUpload currentUrl={form.image_url || null} onUpload={url => setForm(f => ({ ...f, image_url: url }))} onRemove={() => setForm(f => ({ ...f, image_url: '' }))} folder="restaurantes" aspectRatio="aspect-video" />

      {children}

      <Button type="submit" fullWidth loading={saving} size="lg" disabled={submitDisabled}>{submitLabel}</Button>
    </form>
  );
}
