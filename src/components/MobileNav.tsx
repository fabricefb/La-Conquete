import { Home, Calendar, Play, Mail, User } from '../lib/icons';
import type { Page } from '../lib/navigation';

interface MobileNavProps { onNavigate: (page: Page) => void; active: Page; }

// Map secondary pages to the closest bottom-nav tab for active state highlighting
const ACTIVE_ALIAS: Partial<Record<Page, Page>> = {
  predications: 'media',
  blog: 'media',
  emissions: 'media',
  doctrine: 'home',
  about: 'home',
  activities: 'home',
  ministeres: 'home',
  missions: 'home',
  pasteurs: 'home',
  dons: 'home',
  connexion: 'home',
  annonces: 'home',
  communiques: 'home',
  verset: 'home',
  evangelisation: 'home',
  jeunesse: 'home',
  'premiere-visite': 'home',
  'desinscription-newsletter': 'home',
  admin: 'dashboard',
  pastoral: 'dashboard',
  communication: 'dashboard',
  reports: 'dashboard',
  crm: 'dashboard',
};

export function MobileNav({ onNavigate, active }: MobileNavProps) {
  const items = [
    { key: 'home' as Page, label: 'Accueil', icon: Home },
    { key: 'dashboard' as Page, label: 'Profil', icon: User },
    { key: 'events' as Page, label: 'Agenda', icon: Calendar },
    { key: 'media' as Page, label: 'Médias', icon: Play },
    { key: 'contact' as Page, label: 'Contact', icon: Mail },
  ];

  // Resolve the active key through the alias map
  const resolvedActive = ACTIVE_ALIAS[active] ?? active;

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 flex h-16 items-center justify-around glass px-2 lg:hidden pb-[max(0px,env(safe-area-inset-bottom))]">
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = resolvedActive === item.key;
        return (
          <button key={item.key} onClick={() => onNavigate(item.key)}
            className={`relative flex flex-col items-center justify-center gap-0.5 min-w-[48px] min-h-[48px] transition-all duration-300 ${isActive ? 'text-accent-300' : 'text-muted'}`}
            aria-label={item.label}
            aria-current={isActive ? 'page' : undefined}>
            <Icon className="h-5 w-5" strokeWidth={isActive ? 2.5 : 2} />
            <span className="text-[10px] font-semibold uppercase tracking-tight">{item.label}</span>
            {isActive && <span className="absolute -bottom-1 h-1 w-1 rounded-full bg-evangile-600 animate-pulse-gold" />}
          </button>
        );
      })}
    </nav>
  );
}