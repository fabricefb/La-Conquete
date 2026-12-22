import { useCallback, useState, type FormEvent } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { CheckCircle2, Heart, Send } from '../lib/icons';
import type { Page } from '../lib/navigation';

export interface RsvpCounts {
  going: number;
  maybe: number;
}

interface EventRsvpPanelProps {
  eventId: string;
  eventTitle: string;
  counts: RsvpCounts;
  onCountsChange: (eventId: string, counts: RsvpCounts) => void;
  onNavigate: (page: Page) => void;
}

type RsvpStatus = 'going' | 'maybe';

/* Confirmation de présence / intérêt à un événement, sans compte.
   Le navigateur passe par /api/event-rsvp (filtrage robots + limite de débit)
   puis, en développement ou si la Function n'est pas déployée, directement
   par la RPC Supabase qui applique les mêmes validations. */
export function EventRsvpPanel({
  eventId,
  eventTitle,
  counts,
  onCountsChange,
  onNavigate,
}: EventRsvpPanelProps) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<RsvpStatus>('going');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState('');
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<RsvpStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshCounts = useCallback(async () => {
    try {
      const { data, error: rpcError } = await supabase.rpc('get_event_rsvp_counts', {
        p_event_ids: [eventId],
      });
      if (rpcError || !Array.isArray(data) || data.length === 0) return;
      const row = data[0] as { going?: number; maybe?: number };
      onCountsChange(eventId, {
        going: Number(row.going) || 0,
        maybe: Number(row.maybe) || 0,
      });
    } catch {
      /* compteurs non rafraîchis : la réponse reste enregistrée */
    }
  }, [eventId, onCountsChange]);

  const toggleOpen = () => {
    setOpen((prev) => !prev);
    setError(null);
    setStartedAt(Date.now());
  };

  const handleSubmit = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      setError(null);

      if (!consent) {
        setError('Merci de cocher la case pour accepter que nous utilisions ces informations.');
        return;
      }
      if (name.trim().length < 2) {
        setError('Merci d’indiquer votre nom complet.');
        return;
      }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
        setError('Adresse email invalide.');
        return;
      }

      /* Champ piège + délai minimal : on fait croire aux robots que l'envoi
         a réussi, sans écrire en base. */
      if (website.trim() !== '' || Date.now() - startedAt < 1500) {
        setSent(status);
        setOpen(false);
        return;
      }

      setSending(true);
      try {
        let handled = false;

        try {
          const response = await fetch('/api/event-rsvp', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              eventId,
              name: name.trim(),
              email: email.trim(),
              phone: phone.trim(),
              status,
              website,
              startedAt,
            }),
          });
          const contentType = response.headers.get('content-type') || '';
          if (contentType.includes('application/json')) {
            const data = (await response.json().catch(() => ({}))) as { error?: string };
            handled = true;
            if (!response.ok) {
              throw new Error(data.error || 'Votre réponse n’a pas pu être enregistrée. Réessayez.');
            }
          }
        } catch (err) {
          if (handled) throw err;
        }

        if (!handled) {
          if (!isSupabaseConfigured) {
            throw new Error('Les réponses ne sont pas disponibles pour le moment.');
          }
          const { error: rpcError } = await supabase.rpc('submit_public_event_rsvp', {
            p_event_id: eventId,
            p_name: name.trim(),
            p_email: email.trim(),
            p_phone: phone.trim() || null,
            p_status: status,
          });
          if (rpcError) {
            if (rpcError.code === 'PGRST202' || /Could not find the function/i.test(rpcError.message)) {
              throw new Error('Les réponses ne sont pas encore activées. Réessayez dans quelques instants.');
            }
            throw new Error(rpcError.message || 'Votre réponse n’a pas pu être enregistrée. Réessayez.');
          }
        }

        setSent(status);
        setOpen(false);
        await refreshCounts();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Votre réponse n’a pas pu être enregistrée. Réessayez.');
      } finally {
        setSending(false);
      }
    },
    [consent, name, email, phone, website, startedAt, status, eventId, refreshCounts],
  );

  const total = counts.going + counts.maybe;

  return (
    <div className="mt-6 border-t border-line pt-5">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={toggleOpen}
          aria-expanded={open}
          aria-controls={`rsvp-form-${eventId}`}
          className="btn-primary text-sm"
        >
          {open ? (
            <>
              Fermer <span className="sr-only">le formulaire de réponse</span>
            </>
          ) : (
            <>
              <CheckCircle2 className="h-4 w-4" />
              {sent ? 'Modifier ma réponse' : 'Je participe'}
            </>
          )}
        </button>
        {total > 0 && (
          <p className="text-xs text-muted">
            {counts.going > 0 && (
              <>
                <span className="font-semibold text-cream">{counts.going}</span>{' '}
                présent{counts.going > 1 ? 's' : ''}
              </>
            )}
            {counts.going > 0 && counts.maybe > 0 && <span aria-hidden="true"> · </span>}
            {counts.maybe > 0 && (
              <>
                <span className="font-semibold text-cream">{counts.maybe}</span>{' '}
                intéressé{counts.maybe > 1 ? 's' : ''}
              </>
            )}
          </p>
        )}
      </div>

      {sent && !open && (
        <p role="status" aria-live="polite" className="mt-3 flex items-start gap-2 border border-evangile-600/40 bg-evangile-600/10 px-3 py-2.5 text-xs leading-relaxed text-cream">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-evangile-600" />
          <span>
            {sent === 'going'
              ? `Merci ! Votre présence à « ${eventTitle} » est confirmée.`
              : `Merci ! Votre intérêt pour « ${eventTitle} » est noté.`}
          </span>
        </p>
      )}

      {open && (
        <div id={`rsvp-form-${eventId}`} className="mt-4 border border-line bg-bg p-4 sm:p-5">
          {sent && (
            <p role="status" aria-live="polite" className="mb-4 flex items-start gap-2 border border-evangile-600/40 bg-evangile-600/10 px-3 py-2.5 text-xs leading-relaxed text-cream">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-evangile-600" />
              <span>Votre réponse a bien été enregistrée. Vous pouvez la modifier ci-dessous.</span>
            </p>
          )}
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <fieldset>
              <legend className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                Votre réponse
              </legend>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setStatus('going')}
                  aria-pressed={status === 'going'}
                  className={`inline-flex items-center gap-2 border px-3 py-2 text-xs font-semibold transition-colors ${
                    status === 'going'
                      ? 'border-evangile-600 bg-evangile-600 text-white'
                      : 'border-line text-muted hover:border-evangile-600 hover:text-cream'
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Je serai présent(e)
                </button>
                <button
                  type="button"
                  onClick={() => setStatus('maybe')}
                  aria-pressed={status === 'maybe'}
                  className={`inline-flex items-center gap-2 border px-3 py-2 text-xs font-semibold transition-colors ${
                    status === 'maybe'
                      ? 'border-evangile-600 bg-evangile-600 text-white'
                      : 'border-line text-muted hover:border-evangile-600 hover:text-cream'
                  }`}
                >
                  <Heart className="h-3.5 w-3.5" /> Ça m’intéresse
                </button>
              </div>
            </fieldset>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <label htmlFor={`rsvp-name-${eventId}`} className="text-xs text-muted">
                  Nom complet *
                </label>
                <input
                  id={`rsvp-name-${eventId}`}
                  name="name"
                  type="text"
                  required
                  autoComplete="name"
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Votre nom"
                  className="input-surface w-full px-3 py-2.5 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor={`rsvp-email-${eventId}`} className="text-xs text-muted">
                  Adresse email *
                </label>
                <input
                  id={`rsvp-email-${eventId}`}
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  inputMode="email"
                  maxLength={160}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="vous@exemple.com"
                  className="input-surface w-full px-3 py-2.5 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1 sm:col-span-2">
                <label htmlFor={`rsvp-phone-${eventId}`} className="text-xs text-muted">
                  Téléphone (facultatif)
                </label>
                <input
                  id={`rsvp-phone-${eventId}`}
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  maxLength={40}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+243 …"
                  className="input-surface w-full px-3 py-2.5 text-sm"
                />
              </div>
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
                J’accepte que ces informations soient utilisées uniquement pour l’organisation de
                cet événement.{' '}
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
              <label htmlFor={`rsvp-website-${eventId}`}>Site web</label>
              <input
                id={`rsvp-website-${eventId}`}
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
                role="alert"
                className="border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs leading-relaxed text-red-300"
              >
                {error}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={sending}
                aria-busy={sending}
                className="btn-primary text-sm disabled:opacity-60"
              >
                {sending ? (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {sending ? 'Envoi…' : 'Envoyer ma réponse'}
              </button>
              <p className="text-[11px] text-muted">
                Sans compte. Votre réponse peut être modifiée à tout moment.
              </p>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
