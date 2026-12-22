import { useCallback, useState, type FormEvent } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { CheckCircle2, Mail, Send } from '../lib/icons';
import type { Page } from '../lib/navigation';

interface NewsletterSignupProps {
  onNavigate: (page: Page) => void;
  source?: string;
}

export function NewsletterSignup({ onNavigate, source = 'footer' }: NewsletterSignupProps) {
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState('');
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      setError(null);

      if (!consent) {
        setError('Merci de cocher la case pour accepter de recevoir la newsletter.');
        return;
      }

      /* Champ piège + délai minimal : on fait croire aux robots que l'envoi
         a réussi, sans écrire en base. */
      if (website.trim() !== '' || Date.now() - startedAt < 1500) {
        setSent(true);
        return;
      }

      setSending(true);
      try {
        let handled = false;

        /* En production, /api/newsletter filtre et limite le débit.
           En développement (ou si la Function n'est pas déployée), on passe
           directement par la RPC Supabase, qui applique les mêmes contrôles. */
        try {
          const response = await fetch('/api/newsletter', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              email: email.trim(),
              name: null,
              phone: null,
              source,
              consent: true,
              website,
              startedAt,
            }),
          });
          const contentType = response.headers.get('content-type') || '';
          if (contentType.includes('application/json')) {
            const data = (await response.json().catch(() => ({}))) as { error?: string };
            handled = true;
            if (!response.ok) {
              throw new Error(data.error || "L'inscription a échoué. Réessayez.");
            }
          }
        } catch (err) {
          if (handled) throw err;
        }

        if (!handled) {
          if (!isSupabaseConfigured) {
            throw new Error("L'inscription n'est pas disponible pour le moment.");
          }
          const { error: rpcError } = await supabase.rpc('subscribe_newsletter', {
            p_email: email.trim(),
            p_name: null,
            p_phone: null,
            p_source: source,
          });
          if (rpcError) {
            if (rpcError.code === 'PGRST202' || /Could not find the function/i.test(rpcError.message)) {
              throw new Error(
                "L'inscription n'est pas encore disponible. Écrivez-nous à egliseevangeliquelaconquete@gmail.com.",
              );
            }
            throw new Error(rpcError.message || "L'inscription a échoué. Réessayez.");
          }
        }

        setSent(true);
        setEmail('');
        setConsent(false);
        setWebsite('');
        setStartedAt(Date.now());
      } catch (err) {
        setError(err instanceof Error ? err.message : "L'inscription a échoué. Réessayez.");
      } finally {
        setSending(false);
      }
    },
    [email, consent, website, startedAt, source],
  );

  return (
    <section aria-label="Newsletter" className="border-b border-line bg-white/[0.015]">
      <div className="mx-auto flex max-w-8xl flex-col gap-5 px-4 py-6 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:gap-10 lg:px-8">
        <div className="max-w-xl">
          <div className="flex items-center gap-3">
            <span className="h-px w-8 bg-evangile-600" />
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-accent-400">
              Newsletter
            </p>
          </div>
          <p className="mt-2 font-serif text-lg leading-snug text-cream">
            Recevez les nouvelles de La Conquête
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Annonces, événements et messages marquants de l’église. Un email à la fois, désinscription
            possible à tout moment.
          </p>
        </div>

        <div className="w-full lg:max-w-md">
          {sent ? (
            <div role="status" aria-live="polite" className="flex items-start gap-3 border border-evangile-600/50 bg-evangile-600/10 px-4 py-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-evangile-600" />
              <div>
                <p className="text-sm font-medium text-cream">Merci, votre inscription est enregistrée.</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  Vous recevrez nos prochaines nouvelles à l’adresse indiquée.
                </p>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
              <div className="flex flex-col gap-2 sm:flex-row">
                <label htmlFor="newsletter-email" className="sr-only">
                  Votre adresse email
                </label>
                <div className="relative min-w-0 flex-1">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                  <input
                    id="newsletter-email"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    inputMode="email"
                    maxLength={160}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Votre adresse email"
                    aria-describedby={error ? 'newsletter-error' : undefined}
                    className="input-surface w-full py-2.5 pl-10 pr-4 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={sending}
                  aria-busy={sending}
                  className="btn-primary shrink-0 justify-center text-sm"
                >
                  {sending ? (
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  {sending ? 'Inscription…' : 'S’inscrire'}
                </button>
              </div>

              <label className="flex items-start gap-2.5 text-[11px] leading-relaxed text-muted">
                <input
                  type="checkbox"
                  required
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-evangile-600"
                />
                <span>
                  J’accepte de recevoir la newsletter de l’église. Je peux me désinscrire à tout
                  moment.{' '}
                  <button
                    type="button"
                    onClick={() => onNavigate('confidentialite')}
                    className="text-cream underline decoration-cream/30 underline-offset-4 hover:decoration-cream"
                  >
                    Politique de confidentialité
                  </button>
                </span>
              </label>

              {/* Champ piège : invisible pour les humains et les lecteurs d'écran */}
              <div className="absolute left-[-9999px] top-auto h-px w-px overflow-hidden" aria-hidden="true">
                <label htmlFor="newsletter-website">Site web</label>
                <input
                  id="newsletter-website"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </div>

              {error && (
                <p
                  id="newsletter-error"
                  role="alert"
                  className="border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs leading-relaxed text-red-300"
                >
                  {error}
                </p>
              )}
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
