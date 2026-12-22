import { useEffect, useState, useCallback, lazy, Suspense } from 'react';
import type { Page } from './lib/navigation';
import { applyPageSeo, pageFromPath, pagePath } from './lib/seo';

/* ─── Lazy-loaded pages (code splitting — ALL pages) ─── */
import { HomePage } from './pages/HomePage';
const AboutPage = lazy(() => import('./pages/AboutPage').then(m => ({ default: m.AboutPage })));
const DoctrinePage = lazy(() => import('./pages/DoctrinePage').then(m => ({ default: m.DoctrinePage })));
const ActivitiesPage = lazy(() => import('./pages/ActivitiesPage').then(m => ({ default: m.ActivitiesPage })));
const EventsPage = lazy(() => import('./pages/EventsPage').then(m => ({ default: m.EventsPage })));
const MediaPage = lazy(() => import('./pages/MediaPage').then(m => ({ default: m.MediaPage })));
const ContactPage = lazy(() => import('./pages/ContactPage').then(m => ({ default: m.ContactPage })));
const PremiereVisitePage = lazy(() => import('./pages/PremiereVisitePage').then(m => ({ default: m.PremiereVisitePage })));
const NewsletterUnsubscribePage = lazy(() => import('./pages/NewsletterUnsubscribePage').then(m => ({ default: m.NewsletterUnsubscribePage })));
const AdminPage = lazy(() => import('./pages/AdminPage').then(m => ({ default: m.AdminPage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then(m => ({ default: m.DashboardPage })));
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ToastProvider } from './contexts/ToastContext';
import { DynamicThemeProvider } from './contexts/DynamicTheme';
import { AnimationProvider } from './contexts/AnimationProvider';
import { OnboardingFlow } from './components/onboarding/OnboardingFlow';
import { AuthModal } from './components/auth/AuthModal';
import { AudioPlayer } from './components/AudioPlayer';
import { BibleReader } from './components/BibleReader';
import { NotificationCenter } from './components/NotificationCenter';
import { PWAInstallPrompt } from './components/PWAInstallPrompt';

/* ─── Lazy-loaded pages (code splitting) ─── */
const CrmPage = lazy(() => import('./pages/CrmPage').then(m => ({ default: m.CrmPage })));
const PastoralPage = lazy(() => import('./pages/PastoralPage').then(m => ({ default: m.PastoralPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then(m => ({ default: m.ReportsPage })));
const CommunicationPage = lazy(() => import('./pages/CommunicationPage').then(m => ({ default: m.CommunicationPage })));
const PredicationsPage = lazy(() => import('./pages/PredicationsPage').then(m => ({ default: m.PredicationsPage })));
const CommuniquesPage = lazy(() => import('./pages/CommuniquesPage').then(m => ({ default: m.CommuniquesPage })));
const VerseDayPage = lazy(() => import('./pages/VerseDayPage').then(m => ({ default: m.VerseDayPage })));
const AnnoncesPage = lazy(() => import('./pages/AnnoncesPage').then(m => ({ default: m.AnnoncesPage })));
const DonsPage = lazy(() => import('./pages/DonsPage').then(m => ({ default: m.DonsPage })));
const PasteursPage = lazy(() => import('./pages/PasteursPage').then(m => ({ default: m.PasteursPage })));
const MinisteresPage = lazy(() => import('./pages/MinisteresPage').then(m => ({ default: m.MinisteresPage })));
const MissionsPage = lazy(() => import('./pages/MissionsPage').then(m => ({ default: m.MissionsPage })));
const JeunessePage = lazy(() => import('./pages/JeunessePage').then(m => ({ default: m.JeunessePage })));
const EvangelisationPage = lazy(() => import('./pages/EvangelisationPage').then(m => ({ default: m.EvangelisationPage })));
const BlogPage = lazy(() => import('./pages/BlogPage').then(m => ({ default: m.BlogPage })));
const CulteFormPage = lazy(() => import('./pages/CulteFormPage').then(m => ({ default: m.CulteFormPage })));
const FormOrateurBrandedPage = lazy(() => import('./pages/FormOrateurBrandedPage').then(m => ({ default: m.FormOrateurBrandedPage })));
const IntrouvablePage = lazy(() => import('./pages/IntrouvablePage').then(m => ({ default: m.IntrouvablePage })));
const ConfidentialitePage = lazy(() => import('./pages/ConfidentialitePage').then(m => ({ default: m.ConfidentialitePage })));

const VALID_PAGES: Page[] = ['home', 'about', 'doctrine', 'activities', 'events', 'media', 'contact', 'premiere-visite', 'desinscription-newsletter', 'dons', 'admin', 'introuvable', 'connexion', 'dashboard', 'crm', 'reports', 'communication', 'pastoral', 'predications', 'annonces', 'communiques', 'verset', 'pasteurs', 'ministeres', 'missions', 'jeunesse', 'evangelisation', 'blog', 'confidentialite'];

/* Anciennes URL conservées : on redirige vers la page qui porte désormais
   l'information, sans casser les liens déjà partagés. */
const LEGACY_ROUTES: Record<string, Page> = {
  vision: 'about',
  culte: 'activities',
  enseignements: 'blog',
  emissions: 'media',
  emision: 'media',
  departments: 'ministeres',
};

/* Entrée discrète du back-office : #bo ou #backoffice.
   #admin est un leurre : il affiche « page introuvable » et ne doit jamais
   révéler l'adresse réelle de l'administration. */

function getPage(): Page {
  // Les anciens liens #page restent valables : le hash est lu en premier.
  const h = window.location.hash.replace('#', '').replace(/^\/+/, '');
  if (h) {
    const base = h.split('/')[0];
    const resolved = base === 'bo' || base === 'backoffice'
      ? 'admin'
      : base === 'admin'
        ? 'introuvable'
        : LEGACY_ROUTES[base] ?? base;
    return VALID_PAGES.includes(resolved as Page) ? (resolved as Page) : 'home';
  }
  // Pages publiques : URL réelle indexable (/contact, /a-propos…).
  const pathPage = pageFromPath(window.location.pathname);
  if (pathPage) return pathPage;
  /* Toute autre URL est une vraie page introuvable : le middleware renvoie
     déjà un statut 404, l'interface doit rester cohérente. */
  return window.location.pathname === '/' ? 'home' : 'introuvable';
}

/* ─── Page loading spinner ─── */
function PageLoader() {
  return (
    <div className="min-h-screen bg-bg flex items-center justify-center">
      <div className="keep-radius w-8 h-8 border-2 border-accent-400/30 border-t-accent-500 rounded-full animate-spin" />
    </div>
  );
}

/* ─── Check if current route is a form-culte or form-orateur link ─── */
function getFormCulteToken(): string | null {
  const h = window.location.hash.replace('#', '').replace(/^\/+/, '');
  if (h.startsWith('form-culte/')) {
    return h.replace('form-culte/', '');
  }
  return null;
}
function getFormOrateurToken(): string | null {
  const h = window.location.hash.replace('#', '').replace(/^\/+/, '');
  if (h.startsWith('form-orateur/')) {
    return h.replace('form-orateur/', '');
  }
  return null;
}

/* ─── Auth modal state (global) ──────────────────────────── */
export const useAuthModal = () => {
  const [authOpen, setAuthOpen] = useState(false);
  const [authView, setAuthView] = useState<'login' | 'signup'>('login');
  const openAuth = useCallback((view: 'login' | 'signup' = 'login') => {
    setAuthView(view);
    setAuthOpen(true);
  }, []);
  const closeAuth = useCallback(() => setAuthOpen(false), []);
  return { authOpen, authView, openAuth, closeAuth };
};

/* ─── Router with auth modal support ─────────────────────── */
function AppRouter() {
  const [page, setPage] = useState<Page>(getPage);
  const { authOpen, authView, openAuth, closeAuth } = useAuthModal();
  const { user, hasBackOffice, loading: authLoading } = useAuth();
  const [bibleOpen, setBibleOpen] = useState(false);
  const [formToken, setFormToken] = useState<string | null>(getFormCulteToken);
  const [formOrateurToken, setFormOrateurToken] = useState<string | null>(getFormOrateurToken);

  // ── Retour de la connexion Google : ouvrir l'espace personnel ──
  useEffect(() => {
    if (authLoading || !user || hasBackOffice) return;
    if (sessionStorage.getItem('lc_oauth_pending') !== '1') return;
    sessionStorage.removeItem('lc_oauth_pending');
    setPage('dashboard');
  }, [authLoading, user, hasBackOffice, setPage]);

  useEffect(() => {
    // Do NOT overwrite hash if we're showing a form — form URLs must stay intact
    if (formToken || formOrateurToken) return;
    // Handle #connexion route → open auth modal
    if (page === 'connexion') {
      openAuth('login');
      window.history.replaceState(null, '', '/');
      setPage('home');
      return;
    }
    // Préserve un sous-chemin (ex. #blog/mon-article) tant qu'on reste sur la page.
    const raw = window.location.hash.replace('#', '').replace(/^\/+/, '');
    if (raw.split('/')[0] === page && raw !== page) return;

    // Pages publiques : URL réelle, sans dièse, pour l'indexation Google.
    const publicPath = pagePath(page);
    if (publicPath) {
      const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
      if (currentPath === publicPath && !window.location.hash) return;
      if (window.location.hash) {
        window.history.replaceState(null, '', publicPath);
      } else {
        window.history.pushState(null, '', publicPath);
      }
      return;
    }

    // #admin est un leurre : on laisse l'adresse tapée telle quelle.
    if (page === 'introuvable') return;
    // L'espace interne garde son adresse courte : #bo.
    const target = page === 'admin' ? 'bo' : page;
    if (raw === target) return;
    window.location.hash = target;
  }, [page, openAuth, formToken, formOrateurToken, setPage]);

  // Titre, description, canonical et robots propres à chaque page.
  useEffect(() => {
    applyPageSeo(page, Boolean(formToken || formOrateurToken) || page === 'desinscription-newsletter');
  }, [page, formToken, formOrateurToken]);

  /* Pages publiques → registre « angles droits ». L'espace interne conserve
     ses pilules et ses switchs arrondis. */
  useEffect(() => {
    const INTERNAL: Page[] = ['admin', 'dashboard', 'crm', 'reports', 'communication', 'pastoral'];
    document.documentElement.classList.toggle('sharp', !INTERNAL.includes(page));
  }, [page]);

  useEffect(() => {
    const fn = () => {
      const token = getFormCulteToken();
      const orateurToken = getFormOrateurToken();
      if (token) {
        setFormToken(token);
        setFormOrateurToken(null);
      } else if (orateurToken) {
        setFormOrateurToken(orateurToken);
        setFormToken(null);
      } else {
        setFormToken(null);
        setFormOrateurToken(null);
        const raw = window.location.hash.replace('#', '').replace(/^\/+/, '');
        const legacyTarget = LEGACY_ROUTES[raw.split('/')[0]];
        if (legacyTarget) window.location.replace('#' + legacyTarget);
        setPage(getPage());
      }
    };
    window.addEventListener('hashchange', fn);
    window.addEventListener('popstate', fn);
    return () => {
      window.removeEventListener('hashchange', fn);
      window.removeEventListener('popstate', fn);
    };
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [page]);

  const nav = { onNavigate: setPage, openAuth };

  return (
    <>
      <Suspense fallback={<PageLoader />}>
        {formToken ? (
          <CulteFormPage token={formToken} />
        ) : formOrateurToken ? (
          <FormOrateurBrandedPage token={formOrateurToken} />
        ) : (
          <div key={page} className="page-enter">
            {(() => {
              switch (page) {
                case 'home': return <HomePage {...nav} />;
                case 'about': return <AboutPage {...nav} />;
                case 'doctrine': return <DoctrinePage {...nav} />;
                case 'activities': return <ActivitiesPage {...nav} />;
                case 'events': return <EventsPage {...nav} />;
                case 'media': return <MediaPage {...nav} />;
                case 'contact': return <ContactPage {...nav} />;
                case 'premiere-visite': return <PremiereVisitePage {...nav} />;
                case 'desinscription-newsletter': return <NewsletterUnsubscribePage {...nav} />;
                case 'admin': return <AdminPage onNavigate={setPage} />;
                case 'introuvable': return <IntrouvablePage {...nav} />;
                case 'confidentialite': return <ConfidentialitePage {...nav} />;
                case 'dashboard': return <DashboardPage onNavigate={setPage} />;
                case 'crm': return <CrmPage {...nav} />;
                case 'pastoral': return <PastoralPage onNavigate={setPage} />;
                case 'reports': return <ReportsPage {...nav} />;
                case 'communication': return <CommunicationPage onNavigate={setPage} />;
                case 'predications': return <PredicationsPage {...nav} />;
                case 'communiques': return <CommuniquesPage {...nav} />;
                case 'verset': return <VerseDayPage {...nav} />;
                case 'annonces': return <AnnoncesPage {...nav} />;
                case 'dons': return <DonsPage {...nav} />;
                case 'pasteurs': return <PasteursPage {...nav} />;
                case 'ministeres': return <MinisteresPage {...nav} />;
                case 'missions': return <MissionsPage {...nav} />;
                case 'jeunesse': return <JeunessePage {...nav} />;
                case 'evangelisation': return <EvangelisationPage {...nav} />;
                case 'blog': return <BlogPage {...nav} />;
                default: return <HomePage {...nav} />;
              }
            })()}
          </div>
        )}
      </Suspense>
      <AuthModal isOpen={authOpen} onClose={closeAuth} initialView={authView} />
      {/* ── Global Innovation Components ── */}
      <AudioPlayer />
      <PWAInstallPrompt />
      <BibleReader isOpen={bibleOpen} onClose={() => setBibleOpen(false)} />
      {page !== 'admin' && page !== 'dashboard' && <NotificationCenter />}
    </>
  );
}

/* ─── Global onboarding gate ─────────────────────────────────── */
function OnboardingOverlay() {
  const { user, profile, hasBackOffice, loading } = useAuth();

  // Safety net: if localStorage says onboarding was done, never block
  const localDone = user ? localStorage.getItem('lc_onboarding_done') === user.id : false;

  // Skip onboarding for admins — they go directly to the panel
  // Also skip if profile is null (don't trap users in a loop)
  const showOnboarding =
    !loading &&
    !localDone &&
    user !== null &&
    !hasBackOffice &&
    profile !== null &&
    !profile.onboarding_completed;

  if (!showOnboarding) return null;
  return <OnboardingFlow />;
}

export default function App() {
  return (
    <DynamicThemeProvider>
      <AnimationProvider>
        <AuthProvider>
          <ToastProvider>
            <AppRouter />
            <OnboardingOverlay />
          </ToastProvider>
        </AuthProvider>
      </AnimationProvider>
    </DynamicThemeProvider>
  );
}