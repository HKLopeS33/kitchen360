import { Link } from 'react-router-dom';
import logo from '../assets/logo.webp';

const LINKS: { to: string; label: string }[] = [
  { to: '/ajuda', label: 'Central de Ajuda' },
  { to: '/suporte', label: 'Fale Conosco' },
  { to: '/parcerias', label: 'Parcerias' },
  { to: '/trabalhe-conosco', label: 'Trabalhe Conosco' },
  { to: '/privacidade', label: 'Política de Privacidade' },
];

export function Footer() {
  return (
    <footer className="border-t border-[#f0e6cf] bg-white/60 mt-10">
      <div className="max-w-2xl lg:max-w-3xl mx-auto px-4 py-8">
        <div className="flex items-center gap-2 mb-4">
          <img src={logo} alt="Pá Pum" className="h-9 w-auto object-contain" />
        </div>

        <nav className="flex flex-wrap gap-x-5 gap-y-2 mb-5">
          {LINKS.map(l => (
            <Link key={l.to} to={l.to} className="text-xs font-semibold text-[#5e5e5e] hover:text-[#d90b12] transition-colors">
              {l.label}
            </Link>
          ))}
        </nav>

        <p className="text-[11px] text-[#6b6b6b] leading-relaxed">
          © {new Date().getFullYear()} Pá Pum · Pediu, pá pum, chegou!
          <br />
          Todos os direitos reservados.
        </p>
      </div>
    </footer>
  );
}
