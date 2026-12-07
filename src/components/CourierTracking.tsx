import { lazy, Suspense, useEffect, useState } from 'react';
import { Bike, Camera } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useOrderDelivery, useSignedUrl } from '../helpers/couriers';

const DeliveryMap = lazy(() => import('./DeliveryMap'));

/** Cliente acompanha o entregador Pá Pum no mapa (tempo real). */
export function CourierTracking({ orderId, restaurantId }: { orderId: string; restaurantId: string }) {
  const { delivery, courierName } = useOrderDelivery(orderId);
  const [store, setStore] = useState<{ lat: number; lng: number } | null>(null);
  const photo = useSignedUrl(delivery?.status === 'delivered' ? delivery.dropoff_photo : null);
  useEffect(() => {
    supabase.from('restaurants').select('lat, lng').eq('id', restaurantId).maybeSingle().then(({ data }) => {
      const d = data as { lat: number | null; lng: number | null } | null;
      if (d?.lat != null && d?.lng != null) setStore({ lat: d.lat, lng: d.lng });
    });
  }, [restaurantId]);

  if (!delivery || delivery.status === 'cancelled' || delivery.status === 'searching') return null;
  const live = delivery.status === 'accepted' || delivery.status === 'picked_up';
  const courier = live && delivery.courier_lat != null && delivery.courier_lng != null ? { lat: delivery.courier_lat, lng: delivery.courier_lng } : null;
  const fresh = delivery.courier_at && Date.now() - new Date(delivery.courier_at).getTime() < 2 * 60 * 1000;

  return (
    <div className="bg-white rounded-2xl shadow-sm p-4 space-y-3 animate-fade-in-up">
      <div className="flex items-center gap-3">
        <span className="w-11 h-11 rounded-full bg-[#d90b12] text-white flex items-center justify-center shrink-0"><Bike size={20} /></span>
        <div className="min-w-0 flex-1">
          <p className="font-bold text-[#1a1a1a] truncate">{courierName ?? 'Entregador Pá Pum'}</p>
          <p className="text-xs text-[#777]">
            {delivery.status === 'accepted' ? 'Indo até a loja buscar seu pedido' : delivery.status === 'picked_up' ? 'Seu pedido está a caminho 🛵' : 'Pedido entregue'}
            {live && <span className={`ml-1.5 font-bold ${fresh ? 'text-[#2e9e4f]' : 'text-[#aaa]'}`}>· {fresh ? 'ao vivo' : 'aguardando sinal'}</span>}
          </p>
        </div>
      </div>
      {live && (
        <Suspense fallback={<div className="skeleton h-56 rounded-2xl" />}>
          <DeliveryMap store={store} courier={courier} />
        </Suspense>
      )}
      {delivery.status === 'delivered' && delivery.dropoff_photo && (
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#aaa] mb-1.5 flex items-center gap-1"><Camera size={12} /> Foto da entrega</p>
          {photo ? <img src={photo} alt="Foto da entrega" className="w-full max-h-72 object-cover rounded-xl" /> : <div className="skeleton h-40 rounded-xl" />}
        </div>
      )}
    </div>
  );
}
