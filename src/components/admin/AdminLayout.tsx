import { useState, type ReactNode } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useDynamicTheme } from '../../contexts/DynamicTheme';
import { resolveLogo } from '../../lib/brand';
import { useToast } from '../../contexts/ToastContext';
import { downloadLocalBackup } from '../../lib/localBackend';
import {
  Settings, FileText, MapPin, Calendar, Users,
  Image, MessageSquare, Palette, LogOut, ChevronRight,
  Menu, X, Crown, Bell, Heart,
  ClipboardList, Shield, Clock, Building2, LayoutDashboard,
  UserCheck, BookOpen, Zap, Radio, MonitorPlay, Headphones,
  Megaphone, Tv, ScrollText, Newspaper, HardDrive, Download, User, ExternalLink,
} from 'lucide-react';
import type { AdminTab } from '../../types';
import type { Page } from '../../lib/navigation';
import { tabsForProfile, serviceSpaceLabel } from '../../lib/adminAccess';

// ─── Grouped tab definitions ──────────────────────────────────────
interface TabDef { id: AdminTab; label: string; Icon: typeof Settings }
interface TabGroup { title: string; tabs: TabDef[] }

const tabGroups: TabGroup[] = [
  {
    title: 'Monitoring',
    tabs: [
      { id: 'dashboard', label: 'Tableau de bord', Icon: LayoutDashboard },
      { id: 'users', label: 'Utilisateurs', Icon: Shield },
      { id: 'alerts', label: 'Alertes & Visites', Icon: Bell },
    ],
  },
  {
    title: 'Pages',
    tabs: [
      { id: 'homepage_builder', label: "Accueil — sections", Icon: LayoutDashboard },
      { id: 'menu', label: 'Menu du site', Icon: Menu },
      { id: 'guide', label: 'Guide', Icon: BookOpen },
    ],
  },
  {
    title: 'Contenu',
    tabs: [
      { id: 'contents', label: 'Autres pages', Icon: FileText },
      { id: 'visuals', label: 'Photos & vidéos', Icon: Image },
      { id: 'articles', label: 'Articles & actualités', Icon: Newspaper },
      { id: 'activity_cards', label: 'Cartes Explorer', Icon: Image },
      { id: 'predications', label: 'Prédications', Icon: Radio },
      { id: 'audio', label: 'Audio', Icon: Headphones },
      { id: 'theme', label: 'Thème', Icon: Palette },
      { id: 'animations', label: 'Animations', Icon: Zap },
      { id: 'testimonials', label: 'Témoignages', Icon: MessageSquare },
      { id: 'prieres', label: 'Requêtes de prière', Icon: Heart },
      { id: 'messages', label: 'Messages', Icon: MessageSquare },
      { id: 'annonces', label: 'Annonces', Icon: Megaphone },
      { id: 'communiques', label: 'Communiqués', Icon: ScrollText },
      { id: 'emissions', label: 'Émissions', Icon: Tv },
      { id: 'verse_day', label: 'Verset du jour', Icon: BookOpen },
    ],
  },
  {
    title: 'Organisation',
    tabs: [
      { id: 'departments', label: 'Départements', Icon: Building2 },
      { id: 'ministries', label: 'Ministères', Icon: Users },
      { id: 'assignments', label: 'Affectations', Icon: Users },
      { id: 'creneaux', label: 'Créneaux', Icon: Clock },
      { id: 'events', label: 'Événements', Icon: Calendar },
      { id: 'locations', label: 'Lieux & extensions', Icon: MapPin },
      { id: 'media_communication', label: 'Média & Communication', Icon: MonitorPlay },
    ],
  },
  {
    title: 'Pastorale',
    tabs: [
      { id: 'pastors', label: 'Équipe Pastorale', Icon: Crown },
      { id: 'pipeline', label: 'Pipeline Âmes', Icon: Heart },
      { id: 'onboarding', label: 'Onboarding', Icon: ClipboardList },
      { id: 'protocol', label: 'Protocole', Icon: UserCheck },
      { id: 'evangelism', label: 'Évangélisation', Icon: Heart },
    ],
  },
  {
    title: 'Système',
    tabs: [
      { id: 'settings', label: 'Paramètres', Icon: Settings },
      { id: 'live_stream', label: 'Live / Direct', Icon: Radio },
    ],
  },
];

/* Espaces de service : les groupes « Pages » et « Contenu » de
   l'administration n'ont pas lieu d'être chez le pasteur ni chez les rôles
   de service. La vie de l'église est regroupée par usage. */
const staffGroups: TabGroup[] = [
  {
    title: 'Mon espace',
    tabs: [{ id: 'my_space', label: 'Mon espace', Icon: User }],
  },
  {
    title: 'Pilotage',
    tabs: [
      { id: 'dashboard', label: 'Tableau de bord', Icon: LayoutDashboard },
      { id: 'alerts', label: 'Alertes & Visites', Icon: Bell },
    ],
  },
  {
    title: 'Organisation',
    tabs: [
      { id: 'departments', label: 'Départements', Icon: Building2 },
      { id: 'ministries', label: 'Ministères', Icon: Users },
      { id: 'assignments', label: 'Affectations', Icon: Users },
      { id: 'creneaux', label: 'Créneaux', Icon: Clock },
      { id: 'events', label: 'Événements', Icon: Calendar },
      { id: 'media_communication', label: 'Média & Communication', Icon: MonitorPlay },
    ],
  },
  {
    title: 'Communication',
    tabs: [
      { id: 'communiques', label: 'Communiqués', Icon: ScrollText },
      { id: 'annonces', label: 'Annonces', Icon: Megaphone },
      { id: 'messages', label: 'Messages', Icon: MessageSquare },
      { id: 'testimonials', label: 'Témoignages', Icon: MessageSquare },
      { id: 'prieres', label: 'Requêtes de prière', Icon: Heart },
      { id: 'emissions', label: 'Émissions', Icon: Tv },
      { id: 'verse_day', label: 'Verset du jour', Icon: BookOpen },
    ],
  },
  {
    title: 'Pastorale',
    tabs: [
      { id: 'pipeline', label: 'Pipeline Âmes', Icon: Heart },
      { id: 'onboarding', label: 'Onboarding', Icon: ClipboardList },
      { id: 'protocol', label: 'Protocole', Icon: UserCheck },
      { id: 'evangelism', label: 'Évangélisation', Icon: Heart },
    ],
  },
];

interface AdminLayoutProps {
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  onNavigate: (page: Page) => void;
  children: ReactNode;
  isFullAdmin?: boolean;
  extraTabs?: ReadonlySet<AdminTab>;
}

function SidebarNav({
  activeTab,
  onTabChange,
  onClose,
  groups,
}: {
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  onClose?: () => void;
  groups: TabGroup[];
}) {
  return (
    <nav className="flex-1 overflow-y-auto py-5">
      {groups.map((group, gi) => (
        <div key={group.title} className={gi > 0 ? 'mt-6' : ''}>
          {/* ── Section header ── */}
          <div className="mb-1 flex items-center gap-2 px-4">
            <span className="h-1.5 w-1.5 shrink-0 bg-evangile-600" />
            <span className="text-[10px] font-semibold uppercase tracking-[0.26em] text-muted">
              {group.title}
            </span>
          </div>
          {/* ── Tab items ── */}
          <div className="flex flex-col">
            {group.tabs.map(({ id, label, Icon }) => (
              <button
                key={id}
                onClick={() => { onTabChange(id); onClose?.(); }}
                className={`group flex items-center gap-2.5 border-l-2 py-2 pl-[14px] pr-4 text-left text-[13px] font-medium transition-colors duration-200 ${
                  activeTab === id
                    ? 'border-evangile-600 bg-white/[0.04] text-cream'
                    : 'border-transparent text-muted hover:border-line hover:bg-white/[0.02] hover:text-cream'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    activeTab === id ? 'text-[rgb(var(--accent-red-rgb))]' : 'text-muted group-hover:text-cream'
                  }`}
                />
                {label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}

export function AdminLayout({ activeTab, onTabChange, onNavigate, children, isFullAdmin = true, extraTabs }: AdminLayoutProps) {
  const { profile, signOut, isLocalMode } = useAuth();
  const { colorMode } = useDynamicTheme();
  const logoUrl = resolveLogo(colorMode);
  const { addToast } = useToast();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const spaceLabel = serviceSpaceLabel(profile, isFullAdmin);
  const baseTabs = tabsForProfile(profile);
  const allowedTabs: ReadonlySet<AdminTab> =
    extraTabs && extraTabs.size > 0
      ? new Set<AdminTab>([...baseTabs, ...extraTabs])
      : baseTabs;
  const visibleGroups = isFullAdmin
    ? tabGroups
    : staffGroups
        .map((group) => ({
          ...group,
          tabs: group.tabs.filter((tab) => allowedTabs.has(tab.id)),
        }))
        .filter((group) => group.tabs.length > 0);

  async function handleSignOut() {
    try {
      await signOut();
      addToast('Déconnexion réussie', 'success');
    } catch {
      addToast('Erreur lors de la déconnexion', 'error');
    }
  }

  async function handleBackup() {
    try {
      await downloadLocalBackup();
      addToast('Sauvegarde exportée', 'success');
    } catch {
      addToast('Export impossible', 'error');
    }
  }

  return (
    <div className="min-h-screen bg-bg text-cream">
      {/* ─── Top bar ─── */}
      <header className="sticky top-0 z-40 border-b border-line bg-bg px-4 lg:px-6">
        <div className="flex h-16 items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <button
              onClick={() => setSidebarOpen(true)}
              className="flex h-9 w-9 items-center justify-center border border-line text-muted transition-colors hover:border-evangile-600/50 hover:text-cream lg:hidden"
              aria-label="Ouvrir le menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <button
              onClick={() => onNavigate('home')}
              className="logo-plate transition-opacity duration-200 hover:opacity-80"
              aria-label="La Conquête — Voir le site"
            >
              <img
                src={logoUrl}
                alt="Église Évangélique La Conquête"
                className="h-9 w-auto object-contain"
              />
            </button>
            <span className="hidden h-8 w-px shrink-0 bg-line sm:block" />
            <div className="hidden items-center gap-2 sm:flex">
              <span className="h-1.5 w-1.5 shrink-0 bg-evangile-600" />
              <span className="font-hero text-lg uppercase leading-none tracking-[0.08em] text-cream">
                {spaceLabel}
              </span>
            </div>
            {isLocalMode && (
              <span className="shrink-0 border border-evangile-600/60 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.18em] text-[rgb(var(--accent-red-rgb))]">
                Local
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onNavigate('home')}
              className="btn-ghost flex items-center gap-1.5 px-2.5 py-2 text-[10px] uppercase tracking-[0.14em] sm:px-3 sm:tracking-[0.16em]"
              aria-label="Voir le site public"
              title="Voir le site public"
            >
              <ExternalLink className="h-3.5 w-3.5 sm:hidden" />
              <span className="hidden sm:inline">Voir le site</span>
              <span className="sm:hidden">Site</span>
              <ChevronRight className="hidden h-3 w-3 sm:block" />
            </button>
            <div className="flex items-center gap-2.5 border border-line bg-white/[0.03] px-2.5 py-1.5">
              <span className="flex h-6 w-6 items-center justify-center bg-accent-400/15 font-hero text-[11px] leading-none text-accent-400">
                {(profile?.full_name ?? profile?.email ?? 'A').charAt(0).toUpperCase()}
              </span>
              <span className="hidden max-w-[130px] truncate text-xs text-cream sm:inline">
                {profile?.full_name ?? profile?.email}
              </span>
            </div>
            <button
              onClick={handleSignOut}
              className="flex h-9 w-9 items-center justify-center border border-line text-muted transition-colors hover:border-evangile-600/50 hover:text-[rgb(var(--accent-red-rgb))]"
              aria-label="Se déconnecter"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <div className="flex">
        {/* ─── Sidebar (desktop) ─── */}
        <aside className="hidden border-r border-line bg-bg/50 lg:sticky lg:top-16 lg:flex lg:h-[calc(100vh-4rem)] lg:w-60 lg:flex-col">
          <SidebarNav activeTab={activeTab} onTabChange={onTabChange} groups={visibleGroups} />
        </aside>

        {/* ─── Mobile sidebar overlay ─── */}
        {sidebarOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="absolute inset-0 bg-black/60" onClick={() => setSidebarOpen(false)} />
            <aside className="relative flex h-full w-72 flex-col border-r border-line bg-bg">
              <div className="flex h-16 items-center justify-between border-b border-line px-4">
                <div className="flex items-center gap-3">
                  <span className="logo-plate">
                    <img
                      src={logoUrl}
                      alt="Église Évangélique La Conquête"
                      className="h-8 w-auto object-contain"
                    />
                  </span>
                  <span className="font-hero text-lg uppercase leading-none tracking-[0.06em] text-cream">
                    {spaceLabel}
                  </span>
                </div>
                <button
                  onClick={() => setSidebarOpen(false)}
                  className="flex h-8 w-8 items-center justify-center border border-line text-muted transition-colors hover:text-cream"
                  aria-label="Fermer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <SidebarNav activeTab={activeTab} onTabChange={onTabChange} onClose={() => setSidebarOpen(false)} groups={visibleGroups} />
              <div className="mt-auto border-t border-line p-4">
                <button
                  type="button"
                  onClick={() => {
                    setSidebarOpen(false);
                    onNavigate('home');
                  }}
                  className="btn-ghost flex w-full items-center justify-center gap-2 py-2.5 text-[10px] uppercase tracking-[0.16em]"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  Voir le site public
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* ─── Main content ─── */}
        <main className="min-w-0 flex-1">
          <div className="mx-auto max-w-6xl px-4 py-6 lg:px-8 lg:py-10">
            {isLocalMode && (
              <div className="mb-6 flex flex-col gap-3 border border-line border-l-2 border-l-evangile-600 bg-bg-card px-4 py-3 sm:flex-row sm:items-center">
                <HardDrive className="h-4 w-4 shrink-0 text-[rgb(var(--accent-red-rgb))]" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-cream">
                    Mode local
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    Aucune donnée envoyée sur Internet — tout est enregistré dans{' '}
                    <code className="bg-white/10 px-1 text-cream">.local-admin/</code> sur cet ordinateur.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleBackup()}
                  className="btn-ghost shrink-0 px-3 py-2 text-[10px] uppercase tracking-[0.14em]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Exporter
                </button>
              </div>
            )}
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}