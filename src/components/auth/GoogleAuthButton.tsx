/* ═══════════════════════════════════════════════════════════════════
   Connexion sociale — Google et Facebook
   Le numéro de téléphone reste obligatoire : il est demandé juste après
   la première connexion via l'onboarding, qui applique la règle
   « un numéro = un compte ».
   ═══════════════════════════════════════════════════════════════════ */
import { useState, type ReactNode } from 'react';
import { supabase } from '../../lib/supabase';
import { useToast } from '../../contexts/ToastContext';
import { Loader2 } from '../../lib/icons';

const FONT_BODY = { fontFamily: "'Poppins', sans-serif" };

export type OAuthProvider = 'google' | 'facebook';

const PROVIDERS: Record<OAuthProvider, { name: string; icon: ReactNode; queryParams?: Record<string, string> }> = {
  google: {
    name: 'Google',
    queryParams: { prompt: 'select_account' },
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.86c2.26-2.09 3.56-5.17 3.56-8.87Z" />
        <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.93-2.91l-3.86-3c-1.08.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A12 12 0 0 0 12 24Z" />
        <path fill="#FBBC05" d="M5.27 14.28A7.2 7.2 0 0 1 4.89 12c0-.79.14-1.56.38-2.28V6.63H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.37l3.98-3.09Z" />
        <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.42-3.42A11.97 11.97 0 0 0 12 0 12 12 0 0 0 1.29 6.63l3.98 3.09C6.22 6.88 8.87 4.77 12 4.77Z" />
      </svg>
    ),
  },
  facebook: {
    name: 'Facebook',
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#1877F2"
          d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.09 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.96h-1.51c-1.49 0-1.96.93-1.96 1.89v2.26h3.33l-.53 3.49h-2.8V24C19.61 23.09 24 18.1 24 12.07Z"
        />
      </svg>
    ),
  },
};

interface OAuthButtonProps {
  provider: OAuthProvider;
  label: string;
  /** « admin » : reprend le kit du back-office (angles droits, tokens du thème). */
  variant?: 'member' | 'admin';
}

export function OAuthButton({ provider, label, variant = 'member' }: OAuthButtonProps) {
  const { addToast } = useToast();
  const [loading, setLoading] = useState(false);
  const config = PROVIDERS[provider];
  const isAdmin = variant === 'admin';

  const handleClick = async () => {
    setLoading(true);
    try {
      // Sans ce contrôle, Supabase renvoie une page JSON « provider is not enabled ».
      const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
      const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
      if (url && key) {
        try {
          const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });
          if (res.ok) {
            const settings = await res.json();
            if (settings?.external?.[provider] !== true) {
              addToast(
                `La connexion ${config.name} n'est pas encore activée. Contactez l'administrateur du site.`,
                'error',
              );
              return;
            }
          }
        } catch { /* réseau indisponible : on laisse Supabase décider */ }
      }

      // Permet de retrouver le tableau de bord au retour du fournisseur.
      sessionStorage.setItem('lc_oauth_pending', '1');
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: `${window.location.origin}${window.location.pathname}`,
          ...(config.queryParams ? { queryParams: config.queryParams } : {}),
        },
      });

      if (error) {
        sessionStorage.removeItem('lc_oauth_pending');
        const message = error.message || '';
        addToast(
          /not enabled|provider|unsupported/i.test(message)
            ? `La connexion ${config.name} n'est pas encore activée. Contactez l'administrateur du site.`
            : message,
          'error',
        );
      }
    } catch {
      sessionStorage.removeItem('lc_oauth_pending');
      addToast(`La connexion ${config.name} a échoué. Veuillez réessayer.`, 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={loading}
      className={
        isAdmin
          ? 'btn-ghost w-full py-2.5 text-[11px] uppercase tracking-[0.14em] disabled:cursor-not-allowed disabled:opacity-50'
          : 'auth-tab flex w-full cursor-pointer items-center justify-center gap-3 rounded-xl border px-6 py-3.5 text-sm font-semibold transition-all hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50'
      }
      style={isAdmin ? undefined : FONT_BODY}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : config.icon}
      {loading ? 'Redirection…' : label}
    </button>
  );
}

function Divider({ isAdmin }: { isAdmin: boolean }) {
  return (
    <div className="mb-4 flex items-center gap-3">
      <span className={`h-px flex-1 ${isAdmin ? 'bg-line' : 'bg-black/10 dark:bg-white/10'}`} />
      <span
        className={isAdmin ? 'text-[10px] uppercase tracking-[0.2em] text-muted' : 'auth-text-muted text-[11px] uppercase tracking-wider'}
        style={isAdmin ? undefined : FONT_BODY}
      >
        ou
      </span>
      <span className={`h-px flex-1 ${isAdmin ? 'bg-line' : 'bg-black/10 dark:bg-white/10'}`} />
    </div>
  );
}

function Hint({ text }: { text: string }) {
  return (
    <p className="auth-text-muted mt-2 text-center text-[11px]" style={FONT_BODY}>
      {text}
    </p>
  );
}

interface GoogleAuthButtonProps {
  label?: string;
  variant?: 'member' | 'admin';
}

export function GoogleAuthButton({ label = 'Continuer avec Google', variant = 'member' }: GoogleAuthButtonProps) {
  const isAdmin = variant === 'admin';
  return (
    <div className="mt-5">
      <Divider isAdmin={isAdmin} />
      <OAuthButton provider="google" label={label} variant={variant} />
      {!isAdmin && (
        <Hint
          text={
            label === 'Continuer avec Google'
              ? 'Votre numéro de téléphone sera demandé après la première connexion.'
              : 'Le numéro de téléphone sera complété juste après la création du compte.'
          }
        />
      )}
    </div>
  );
}

interface SocialAuthButtonsProps {
  googleLabel?: string;
  facebookLabel?: string;
  hint?: string;
}

/** Google + Facebook, un seul séparateur et une seule mention du téléphone. */
export function SocialAuthButtons({
  googleLabel = 'Continuer avec Google',
  facebookLabel = 'Continuer avec Facebook',
  hint = 'Votre numéro de téléphone sera demandé après la première connexion.',
}: SocialAuthButtonsProps) {
  return (
    <div className="mt-5">
      <Divider isAdmin={false} />
      <div className="space-y-2.5">
        <OAuthButton provider="google" label={googleLabel} />
        <OAuthButton provider="facebook" label={facebookLabel} />
      </div>
      <Hint text={hint} />
    </div>
  );
}
