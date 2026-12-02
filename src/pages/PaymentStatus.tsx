import { useEffect, useState } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { CheckCircle, XCircle, Clock, ArrowLeft, MapPin } from 'lucide-react';

const config = {
  sucesso: {
    icon: <CheckCircle size={64} className="text-[#1b7a3a]" />,
    title: 'Pagamento aprovado!',
    desc: 'Seu pedido foi confirmado e o estabelecimento já está preparando.',
    bg: 'bg-[#e6f6ea]',
    color: 'text-[#1b7a3a]',
  },
  pendente: {
    icon: <Clock size={64} className="text-yellow-500" />,
    title: 'Pagamento pendente',
    desc: 'Seu pagamento está sendo processado. Assim que confirmado, o estabelecimento iniciará o preparo.',
    bg: 'bg-yellow-50',
    color: 'text-yellow-700',
  },
  falha: {
    icon: <XCircle size={64} className="text-red-500" />,
    title: 'Pagamento recusado',
    desc: 'Não foi possível processar seu pagamento. Tente novamente com outro método.',
    bg: 'bg-red-50',
    color: 'text-red-700',
  },
};

export function PaymentStatus() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const status = (params.get('status') ?? 'falha') as keyof typeof config;
  const orderNum = params.get('order');
  const orderId = params.get('orderId');
  const cfg = config[status] ?? config.falha;

  const willRedirect = !!orderId && (status === 'sucesso' || status === 'pendente');
  const [count, setCount] = useState(3);

  useEffect(() => {
    if (!willRedirect) return;
    if (count <= 0) {
      navigate(`/pedido/${orderId}`, { replace: true });
      return;
    }
    const t = setTimeout(() => setCount(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [willRedirect, count, orderId, navigate]);

  return (
    <div className="min-h-screen bg-[#f7f5f0] flex items-center justify-center p-4">
      <div className={`w-full max-w-sm ${cfg.bg} rounded-3xl p-8 text-center shadow-lg animate-scale-in`}>
        <div className="flex justify-center mb-4">{cfg.icon}</div>
        <h1 className={`text-2xl font-black mb-2 ${cfg.color}`}>{cfg.title}</h1>
        {orderNum && (
          <p className="text-sm font-semibold text-[#555] mb-2">Pedido #{orderNum}</p>
        )}
        <p className="text-sm text-[#666] mb-2">{cfg.desc}</p>

        {willRedirect && (
          <p className="text-xs text-[#888] mb-6">
            Redirecionando para o acompanhamento do pedido em {count}s...
          </p>
        )}

        <div className={`space-y-3 ${willRedirect ? '' : 'mt-6'}`}>
          {willRedirect && (
            <Link to={`/pedido/${orderId}`}
              className="flex items-center justify-center gap-2 bg-gradient-to-b from-[#c4080f] to-[#d90b12] text-white font-semibold px-6 py-3 rounded-xl shadow-[0_2px_10px_rgba(217,11,18,0.28)] hover:brightness-110 active:scale-[0.98] transition-all">
              <MapPin size={16} /> Acompanhar pedido agora
            </Link>
          )}
          <Link to="/restaurantes"
            className={`flex items-center justify-center gap-2 font-semibold px-6 py-3 rounded-xl transition-colors ${
              willRedirect
                ? 'bg-white text-[#d90b12] hover:bg-gray-50'
                : 'bg-[#d90b12] text-white hover:bg-[#b8070d]'
            }`}>
            <ArrowLeft size={16} /> Voltar aos estabelecimentos
          </Link>
        </div>
      </div>
    </div>
  );
}
