import { useEffect, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { useDynamicTheme } from '../contexts/DynamicTheme';
import { SiteHeader } from '../components/SiteHeader';
import { SiteFooter } from '../components/SiteFooter';
import { MobileNav } from '../components/MobileNav';
import { ArrowLeft, CheckCircle2, Mail } from '../lib/icons';
import { CHURCH } from '../lib/church';
import type { Page } from '../lib/navigation';

interface NewsletterUnsubscribePageProps {
  onNavigate: (page: Page) => void;
}

type Status = 'loading' | 'done' | 'missing' | 'invalid' | 'error';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function NewsletterUnsubscribePage({ onNavigate }: NewsletterUnsubscribePageProps) {
  const { colorMode, toggleColorMode } = useDynamicTheme();
  const [status, setStatus] = useState<Status>('loading');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('token') || '';
    if (!token) {
      setStatus('missing');
      return;
    }
    if (!UUID_RE.test(token)) {
      setStatus('invalid');
      return;
    }
    if (!isSupabaseConfigured) {
      setStatus('error');
      setErrorMessage("Le service n'est pas disponible pour le moment.");
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const { error } = await supabase.rpc('unsubscribe_newsletter', { p_token: token });
        if (cancelled) return;
        if (error) {
          if (error.code === 'PGRST202' || /Could not find the function/i.test(error.message)) {
            setErrorMessage(
              "La désinscription en ligne n'est pas encore activée. Écrivez-nous pour être retiré(e) de la liste.",
            );
          } else {
            setErrorMessage("La désinscription a échoué. Réessayez ou écrivez-nous.");
          }
          setStatus('error');
          return;
        }
        setStatus('done');
      } catch {
        if (cancelled) return;
        setErrorMessage("La désinscription a échoué. Réessayez ou écrivez-nous.");
        setStatus('error');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="min-h-screen bg-bg text-cream font-sans mobile-bottom-pad">
      <SiteHeader onNavigate={onNavigate} activePage="home" />
      <MobileNav onNavigate={onNavigate} active="home" />

      <main className="px-4 pb-20 pt-28 sm:px-6 lg:px-8">
        <div className="mx-auto w-full max-w-2xl">
          <button
            onClick={() => onNavigate('home')}
            className="mb-8 inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted transition-colors hover:text-cream"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Retour au site
          </button>

          <div className="reveal in">
            <div className="flex h-14 w-14 items-center justify-center border border-line bg-bg-card">
              {status === 'done' ? (
                <CheckCircle2 className="h-6 w-6 text-evangile-600" />
              ) : (
                <Mail className="h-6 w-6 text-evangile-600" />
              )}
            </div>

            <p className="section-eyebrow mt-8">Newsletter</p>
            <h1 className="section-title mt-4 text-[clamp(2rem,5vw,3rem)]">
              {status === 'done' ? 'Vous êtes désinscrit(e)' : 'Désinscription de la newsletter'}
            </h1>

            {status === 'loading' && (
              <div className="mt-8 flex items-center gap-3 text-sm text-muted" role="status" aria-live="polite">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-evangile-600 border-t-transparent" />
                Vérification de votre lien…
              </div>
            )}

            {status === 'done' && (
              <p className="mt-4 text-sm leading-relaxed text-muted sm:text-base">
                Votre adresse a bien été retirée de la liste. Vous ne recevrez plus la lettre
                d’information de {CHURCH.name}. Si vous changez d’avis, vous pourrez vous réinscrire
                depuis le pied de page du site ou en nous écrivant.
              </p>
            )}

            {status === 'missing' && (
              <p className="mt-4 text-sm leading-relaxed text-muted sm:text-base">
                Ce lien ne contient pas de jeton de désinscription. Ouvrez le lien complet présent
                dans l’email que vous avez reçu, ou écrivez-nous à{' '}
                <a
                  href={`mailto:${CHURCH.email}`}
                  className="text-cream underline decoration-evangile-600 decoration-2 underline-offset-4"
                >
                  {CHURCH.email}
                </a>{' '}
                pour être retiré(e) de la liste.
              </p>
            )}

            {status === 'invalid' && (
              <p className="mt-4 text-sm leading-relaxed text-muted sm:text-base">
                Ce lien de désinscription n’est pas valide. Vérifiez qu’il n’a pas été coupé en deux
                par votre messagerie, ou écrivez-nous à{' '}
                <a
                  href={`mailto:${CHURCH.email}`}
                  className="text-cream underline decoration-evangile-600 decoration-2 underline-offset-4"
                >
                  {CHURCH.email}
                </a>
                .
              </p>
            )}

            {status === 'error' && (
              <div className="mt-4 border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm leading-relaxed text-red-300" role="alert">
                {errorMessage}{' '}
                <a
                  href={`mailto:${CHURCH.email}`}
                  className="text-cream underline decoration-evangile-600 decoration-2 underline-offset-4"
                >
                  {CHURCH.email}
                </a>
              </div>
            )}

            <div className="mt-8 flex flex-wrap gap-3">
              <button onClick={() => onNavigate('home')} className="btn-primary text-sm">
                Retour à l’accueil
              </button>
              <button onClick={() => onNavigate('contact')} className="btn-ghost text-sm">
                Nous écrire
              </button>
            </div>
          </div>
        </div>
      </main>

      <div className="footer-spacer" />
      <SiteFooter onNavigate={onNavigate} theme={colorMode} onToggleTheme={toggleColorMode} />
    </div>
  );
}
