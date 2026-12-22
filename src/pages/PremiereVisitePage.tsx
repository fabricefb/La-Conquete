import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { db, buildSettingsMap, isSupabaseConfigured, supabase } from '../lib/supabase';
import { useDynamicTheme } from '../contexts/DynamicTheme';
import { useToast } from '../contexts/ToastContext';
import { useReveal } from '../lib/hooks';
import { SiteHeader } from '../components/SiteHeader';
import { SiteFooter } from '../components/SiteFooter';
import { MobileNav } from '../components/MobileNav';
import { UniversalHero } from '../components/UniversalHero';
import { FaqReassurance } from '../components/home/FaqReassurance';
import { FAQ_ITEMS_DEFAULT, FAQ_REASSURANCE_DEFAULT } from '../lib/faq';
import { useServiceTimes } from '../lib/hooks/useServiceTimes';
import { CHURCH, churchSetting } from '../lib/church';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Heart,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Send,
  Users,
} from '../lib/icons';
import type { Page } from '../lib/navigation';

interface PremiereVisitePageProps {
  onNavigate: (page: Page) => void;
}

interface VisitFormState {
  name: string;
  phone: string;
  email: string;
  address: string;
  visitType: string;
  preferredDate: string;
  message: string;
  consent: boolean;
}

const EMPTY_FORM: VisitFormState = {
  name: '',
  phone: '',
  email: '',
  address: '',
  visitType: 'suivi',
  preferredDate: '',
  message: '',
  consent: false,
};

const VISIT_TYPES = [
  { value: 'suivi', label: 'Je viens pour la première fois / je souhaite être suivi(e)' },
  { value: 'pastorale', label: 'Je souhaite une visite pastorale' },
  { value: 'encouragement', label: 'J’ai besoin d’encouragement ou de prière' },
  { value: 'evangelisation', label: 'Je voudrais en savoir plus sur la foi' },
  { value: 'malade', label: 'Demander une visite à une personne malade' },
] as const;

const WELCOME_STEPS = [
  {
    icon: Users,
    title: 'Un accueil chaleureux',
    text: 'Dès votre arrivée, l’équipe d’accueil vous reçoit et vous oriente. Vous pouvez venir seul ou en famille, sans être mis dans l’embarras.',
  },
  {
    icon: BookOpen,
    title: 'Un culte vivant',
    text: 'Louange, prière et enseignement biblique rythment le culte principal du dimanche. Chacun peut y participer à son rythme.',
  },
  {
    icon: Heart,
    title: 'Les familles bienvenues',
    text: 'Les enfants sont les bienvenus : venez en famille et laissez-vous guider par l’équipe d’accueil pour trouver votre place.',
  },
  {
    icon: MessageCircle,
    title: 'Après le culte',
    text: 'L’équipe pastorale reste disponible pour prier avec vous, répondre à vos questions et vous présenter les départements de l’église.',
  },
] as const;

function RevealSection({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  const { ref, visible } = useReveal();
  return <div ref={ref} className={`reveal ${visible ? 'in' : ''} ${className}`}>{children}</div>;
}

function todayLocalIso(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export function PremiereVisitePage({ onNavigate }: PremiereVisitePageProps) {
  const { colorMode, toggleColorMode } = useDynamicTheme();
  const { addToast } = useToast();
  const serviceTimes = useServiceTimes();

  const [settingsMap, setSettingsMap] = useState<Record<string, string>>({});
  const [form, setForm] = useState<VisitFormState>(EMPTY_FORM);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [website, setWebsite] = useState('');
  const [formStartedAt, setFormStartedAt] = useState(() => Date.now());

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    db.getSettings()
      .then((settings) => {
        if (!cancelled) setSettingsMap(buildSettingsMap(settings));
      })
      .catch(() => {
        /* repli sur les coordonnées officielles */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const phone = churchSetting(settingsMap, 'phone', CHURCH.phone.display);
  const phoneHref = settingsMap['phone'] ? `tel:${phone.replace(/[^+\d]/g, '')}` : CHURCH.phone.href;
  const email = churchSetting(settingsMap, 'email', CHURCH.email);
  const address = churchSetting(settingsMap, 'address', CHURCH.address.street);
  const city = churchSetting(settingsMap, 'city', CHURCH.address.city);
  const whatsappNumber = (settingsMap['whatsapp'] || CHURCH.phone.href.replace(/\D/g, '')).replace(/\D/g, '');
  const whatsappHref = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
    "Bonjour, je prépare ma première visite à l'Église Évangélique La Conquête et j'aimerais quelques informations.",
  )}`;
  const directionsHref = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    `${address}, ${city}`,
  )}`;
  const mainService = serviceTimes.find((s) => s.weekday === 0) ?? serviceTimes[0];
  const minDate = todayLocalIso();

  const updateField = useCallback(
    <K extends keyof VisitFormState>(field: K, value: VisitFormState[K]) => {
      setForm((prev) => ({ ...prev, [field]: value }));
    },
    [],
  );

  const handleSubmit = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      setFormError(null);

      if (!form.consent) {
        setFormError('Merci de confirmer que vous acceptez d’être recontacté(e).');
        return;
      }

      /* Champ piège + délai minimal : on fait croire aux robots que l’envoi
         a réussi, sans écrire en base. */
      if (website.trim() !== '' || Date.now() - formStartedAt < 1500) {
        setSent(true);
        return;
      }

      setSending(true);
      try {
        let handled = false;

        /* En production, /api/visit-request filtre et limite le débit.
           En développement (ou si la Function n’est pas déployée), on passe
           directement par la RPC Supabase, qui applique les mêmes contrôles. */
        try {
          const response = await fetch('/api/visit-request', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              name: form.name,
              phone: form.phone,
              email: form.email,
              address: form.address,
              visitType: form.visitType,
              preferredDate: form.preferredDate,
              message: form.message,
              website,
              startedAt: formStartedAt,
            }),
          });
          const contentType = response.headers.get('content-type') || '';
          if (contentType.includes('application/json')) {
            const data = (await response.json().catch(() => ({}))) as { error?: string };
            handled = true;
            if (!response.ok) {
              throw new Error(data.error || "L’envoi a échoué. Réessayez.");
            }
          }
        } catch (error) {
          if (handled) throw error;
        }

        if (!handled) {
          const { error } = await supabase.rpc('submit_public_visit_request', {
            p_name: form.name.trim(),
            p_phone: form.phone.trim(),
            p_email: form.email.trim() || null,
            p_address: form.address.trim() || null,
            p_visit_type: form.visitType,
            p_preferred_date: form.preferredDate || null,
            p_message: form.message.trim() || null,
          });
          if (error) {
            if (error.code === 'PGRST202' || /Could not find the function/i.test(error.message)) {
              throw new Error(
                'Le formulaire n’est pas encore disponible. Contactez-nous par téléphone ou WhatsApp.',
              );
            }
            throw new Error(error.message || "L’envoi a échoué. Réessayez.");
          }
        }

        setSent(true);
        addToast('Votre demande a bien été envoyée.', 'success');
        setForm(EMPTY_FORM);
        setWebsite('');
        setFormStartedAt(Date.now());
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Une erreur est survenue.';
        setFormError(message);
        addToast(`Erreur : ${message}`, 'error');
      } finally {
        setSending(false);
      }
    },
    [form, website, formStartedAt, addToast],
  );

  return (
    <div className="min-h-screen bg-bg text-cream font-sans mobile-bottom-pad">
      <SiteHeader onNavigate={onNavigate} activePage="premiere-visite" />

      <main>
        <UniversalHero
          pageKey="premiere-visite"
          defaultBadge="Première visite"
          defaultTitle="Vous venez pour la première fois ?"
          defaultSubtitle="Que vous soyez de passage ou installé à Lubumbashi, vous êtes attendu. Voici comment se déroule votre première visite à La Conquête."
          bgImage="/church-photo-2.webp"
        />

        {/* ─── ACCÈS RAPIDE ─── */}
        <section className="border-b border-line bg-bg-card" aria-label="Informations pratiques">
          <div className="mx-auto grid max-w-7xl gap-px bg-line sm:grid-cols-3">
            <a
              href={directionsHref}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-start gap-4 bg-bg-card p-5 transition-colors hover:bg-bg-elevated sm:p-6"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center border border-line text-evangile-600 transition-colors group-hover:border-evangile-600">
                <MapPin className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="person-role">Adresse</span>
                <span className="mt-1.5 block truncate text-sm font-medium text-cream">{address}</span>
                <span className="mt-0.5 block text-xs text-muted">{city} · Itinéraire</span>
              </span>
            </a>

            <a
              href={phoneHref}
              className="group flex items-start gap-4 bg-bg-card p-5 transition-colors hover:bg-bg-elevated sm:p-6"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center border border-line text-evangile-600 transition-colors group-hover:border-evangile-600">
                <Phone className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="person-role">Téléphone</span>
                <span className="mt-1.5 block text-sm font-medium text-cream">{phone}</span>
                <span className="mt-0.5 block text-xs text-muted">Appel ou WhatsApp</span>
              </span>
            </a>

            <div className="flex items-start gap-4 bg-bg-card p-5 sm:p-6">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center border border-line text-evangile-600">
                <Clock className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="person-role">Culte principal</span>
                <span className="mt-1.5 block text-sm font-medium text-cream">
                  {mainService ? `${mainService.day} · ${mainService.time}` : 'Dimanche · 08h00 – 10h30'}
                </span>
                <span className="mt-0.5 block text-xs text-muted">Entrée libre, sans inscription</span>
              </span>
            </div>
          </div>
        </section>

        {/* ─── CE QUI VOUS ATTEND ─── */}
        <section className="px-4 py-16 md:py-24">
          <div className="mx-auto max-w-7xl">
            <RevealSection>
              <p className="section-label">Votre première visite</p>
              <h2 className="section-title mt-4">Ce qui vous attend</h2>
              <div className="rule-accent mt-6" />
              <p className="mt-6 max-w-2xl text-sm leading-relaxed text-muted">
                Pas de code vestimentaire particulier, pas de présentation forcée : venez comme vous êtes.
                Voici les grandes étapes d’un dimanche à La Conquête.
              </p>
            </RevealSection>

            <div className="mt-10 grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-4">
              {WELCOME_STEPS.map(({ icon: Icon, title, text }, i) => (
                <RevealSection key={title} className={`reveal-delay-${(i % 4) + 1}`}>
                  <div className="h-full bg-bg-card p-6">
                    <span className="flex h-10 w-10 items-center justify-center border border-line text-evangile-600">
                      <Icon className="h-4 w-4" />
                    </span>
                    <h3 className="card-title mt-5 text-lg">{title}</h3>
                    <p className="mt-3 text-sm leading-relaxed text-muted">{text}</p>
                  </div>
                </RevealSection>
              ))}
            </div>
          </div>
        </section>

        {/* ─── HORAIRES + ACCÈS ─── */}
        <section className="border-y border-line bg-bg-card px-4 py-16 md:py-24">
          <div className="mx-auto grid max-w-7xl gap-12 lg:grid-cols-2">
            <RevealSection>
              <p className="section-label">Horaires</p>
              <h2 className="section-title mt-4">Nos cultes</h2>
              <div className="rule-accent mt-6" />
              <p className="mt-5 max-w-md text-sm leading-relaxed text-muted">
                Les rendez-vous hebdomadaires sont ouverts à tous. Vous pouvez venir à celui qui vous convient,
                sans prévenir.
              </p>
              <div className="mt-8 border-t border-line">
                {serviceTimes.map(({ day, service, time }) => (
                  <div
                    key={`${day}-${service}`}
                    className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line py-4"
                  >
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-evangile-600">{day}</p>
                      <p className="mt-1 text-sm font-medium text-cream">{service}</p>
                    </div>
                    <p className="text-sm text-muted">{time}</p>
                  </div>
                ))}
              </div>
              <div className="mt-6 flex flex-wrap items-center gap-4">
                <button onClick={() => onNavigate('events')} className="btn-ghost text-sm">
                  Voir l’agenda <ArrowRight className="h-4 w-4" />
                </button>
                <button onClick={() => onNavigate('activities')} className="btn-link">
                  Tous les horaires <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </RevealSection>

            <RevealSection className="reveal-delay-1">
              <p className="section-label">Nous trouver</p>
              <h2 className="section-title mt-4">Votre arrivée</h2>
              <div className="rule-accent mt-6" />
              <div className="mt-8 border border-line bg-bg">
                <div className="flex items-start gap-4 border-b border-line p-5">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-evangile-600" />
                  <div>
                    <p className="person-role">Adresse</p>
                    <p className="mt-2 text-sm leading-relaxed text-cream">{address}, {city}</p>
                    <p className="mt-1 text-xs text-muted">{CHURCH.address.landmark} · {CHURCH.address.country}</p>
                  </div>
                </div>
                <div className="flex items-start gap-4 border-b border-line p-5">
                  <Phone className="mt-0.5 h-4 w-4 shrink-0 text-evangile-600" />
                  <div>
                    <p className="person-role">Téléphone</p>
                    <a href={phoneHref} className="mt-2 block text-sm text-cream transition-colors hover:text-evangile-600">
                      {phone}
                    </a>
                  </div>
                </div>
                <div className="flex items-start gap-4 p-5">
                  <Mail className="mt-0.5 h-4 w-4 shrink-0 text-evangile-600" />
                  <div>
                    <p className="person-role">Email</p>
                    <a href={`mailto:${email}`} className="mt-2 block break-all text-sm text-cream transition-colors hover:text-evangile-600">
                      {email}
                    </a>
                  </div>
                </div>
              </div>
              <div className="mt-6 flex flex-wrap gap-3">
                <a
                  href={directionsHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary text-sm"
                >
                  <MapPin className="h-4 w-4" /> Itinéraire Google Maps
                </a>
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-ghost text-sm"
                >
                  <MessageCircle className="h-4 w-4" /> WhatsApp
                </a>
              </div>
              <p className="mt-4 text-xs leading-relaxed text-muted">
                Besoin d’aide pour vous repérer ? Appelez-nous au{' '}
                <a href={phoneHref} className="font-semibold text-cream underline decoration-evangile-600 decoration-2 underline-offset-4">
                  {phone}
                </a>.
              </p>
            </RevealSection>
          </div>
        </section>

        {/* ─── FORMULAIRE DE CONTACT / VISITE ─── */}
        <section id="demande" className="scroll-mt-24 px-4 py-16 md:py-24">
          <div className="mx-auto max-w-7xl">
            <div className="grid gap-12 lg:grid-cols-5">
              <RevealSection className="lg:col-span-2">
                <p className="section-label">Se faire connaître</p>
                <h2 className="section-title mt-4 text-[clamp(1.8rem,3.4vw,2.5rem)]">Préparez votre visite</h2>
                <div className="rule-accent mt-5" />
                <p className="mt-5 text-sm leading-relaxed text-muted">
                  Dites-nous simplement que vous venez : l’équipe pastorale vous recontacte pour confirmer votre
                  venue, répondre à vos questions et, si vous le souhaitez, vous accompagner.
                </p>
                <ul className="mt-6 space-y-3">
                  {[
                    'Aucun engagement : vous venez comme vous êtes.',
                    'Vos coordonnées servent uniquement à vous recontacter.',
                    'Vous pouvez aussi demander une visite pastorale ou une prière.',
                  ].map((point) => (
                    <li key={point} className="flex items-start gap-3 text-[13.5px] leading-relaxed text-cream/85">
                      <span className="mt-[8px] h-px w-5 shrink-0 bg-evangile-600" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
                <div className="panel mt-8 p-5">
                  <p className="person-role">Besoin d’une réponse rapide ?</p>
                  <p className="mt-2 text-sm leading-relaxed text-muted">
                    Le bureau pastoral répond du lundi au vendredi, de 10h à 18h00.
                  </p>
                  <a
                    href={phoneHref}
                    className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-cream transition-colors hover:text-evangile-600"
                  >
                    <Phone className="h-3.5 w-3.5 text-evangile-600" />
                    {phone}
                  </a>
                </div>
              </RevealSection>

              <RevealSection className="lg:col-span-3 reveal-delay-1">
                <div className="panel p-6 md:p-8">
                  <p className="section-label">Demande</p>
                  <h2 className="section-title mt-3 text-[clamp(1.8rem,3.4vw,2.5rem)]">
                    Je prépare ma visite
                  </h2>
                  <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted">
                    Les champs marqués d’un astérisque sont obligatoires.
                  </p>
                  <div className="rule mt-5 mb-6" />

                  {sent ? (
                    <div className="py-12 text-center" role="status" aria-live="polite">
                      <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center bg-evangile-600 text-white">
                        <CheckCircle2 className="h-6 w-6" />
                      </div>
                      <h3 className="section-title text-[clamp(1.6rem,3vw,2.25rem)]">Demande bien reçue</h3>
                      <p className="mt-2 text-muted">
                        Merci ! L’équipe pastorale vous recontactera pour préparer votre visite.
                      </p>
                      <div className="mt-6 flex flex-wrap justify-center gap-3">
                        <a
                          href={whatsappHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-primary text-sm"
                        >
                          <MessageCircle className="h-4 w-4" /> Nous écrire sur WhatsApp
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            setSent(false);
                            setFormError(null);
                            setFormStartedAt(Date.now());
                          }}
                          className="btn-ghost text-sm"
                        >
                          Envoyer une autre demande
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form
                      onSubmit={handleSubmit}
                      className="relative flex flex-col gap-4"
                      aria-describedby={formError ? 'visit-form-error' : undefined}
                    >
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label htmlFor="visit-name" className="mb-1.5 block text-xs font-medium text-muted">
                            Nom complet <span className="text-accent-400" aria-hidden="true">*</span>
                          </label>
                          <input
                            id="visit-name"
                            name="name"
                            type="text"
                            required
                            autoComplete="name"
                            maxLength={120}
                            value={form.name}
                            onChange={(e) => updateField('name', e.target.value)}
                            placeholder="Votre nom et prénom"
                            className="input-surface w-full px-4 py-3 text-sm"
                          />
                        </div>
                        <div>
                          <label htmlFor="visit-phone" className="mb-1.5 block text-xs font-medium text-muted">
                            Téléphone <span className="text-accent-400" aria-hidden="true">*</span>
                          </label>
                          <input
                            id="visit-phone"
                            name="phone"
                            type="tel"
                            required
                            autoComplete="tel"
                            inputMode="tel"
                            maxLength={40}
                            value={form.phone}
                            onChange={(e) => updateField('phone', e.target.value)}
                            placeholder={CHURCH.phone.display}
                            className="input-surface w-full px-4 py-3 text-sm"
                          />
                        </div>
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label htmlFor="visit-email" className="mb-1.5 block text-xs font-medium text-muted">
                            Adresse email <span className="text-muted/50">(facultatif)</span>
                          </label>
                          <input
                            id="visit-email"
                            name="email"
                            type="email"
                            autoComplete="email"
                            inputMode="email"
                            maxLength={160}
                            value={form.email}
                            onChange={(e) => updateField('email', e.target.value)}
                            placeholder="vous@email.com"
                            className="input-surface w-full px-4 py-3 text-sm"
                          />
                        </div>
                        <div>
                          <label htmlFor="visit-address" className="mb-1.5 block text-xs font-medium text-muted">
                            Quartier / commune <span className="text-muted/50">(facultatif)</span>
                          </label>
                          <input
                            id="visit-address"
                            name="address"
                            type="text"
                            autoComplete="address-level2"
                            maxLength={300}
                            value={form.address}
                            onChange={(e) => updateField('address', e.target.value)}
                            placeholder="Ex. : Q. Bel Air, Lubumbashi"
                            className="input-surface w-full px-4 py-3 text-sm"
                          />
                        </div>
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label htmlFor="visit-type" className="mb-1.5 block text-xs font-medium text-muted">
                            Votre demande <span className="text-accent-400" aria-hidden="true">*</span>
                          </label>
                          <select
                            id="visit-type"
                            name="visitType"
                            required
                            value={form.visitType}
                            onChange={(e) => updateField('visitType', e.target.value)}
                            className="input-surface w-full px-4 py-3 text-sm"
                          >
                            {VISIT_TYPES.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="visit-date" className="mb-1.5 block text-xs font-medium text-muted">
                            Date de visite souhaitée <span className="text-muted/50">(facultatif)</span>
                          </label>
                          <input
                            id="visit-date"
                            name="preferredDate"
                            type="date"
                            min={minDate}
                            value={form.preferredDate}
                            onChange={(e) => updateField('preferredDate', e.target.value)}
                            className="input-surface w-full px-4 py-3 text-sm"
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="visit-message" className="mb-1.5 block text-xs font-medium text-muted">
                          Votre message <span className="text-muted/50">(facultatif)</span>
                        </label>
                        <textarea
                          id="visit-message"
                          name="message"
                          rows={4}
                          maxLength={2000}
                          autoComplete="off"
                          value={form.message}
                          onChange={(e) => updateField('message', e.target.value)}
                          placeholder="Une question, une précision sur votre venue…"
                          className="input-surface w-full resize-none px-4 py-3 text-sm"
                        />
                      </div>

                      <label className="flex items-start gap-3 text-xs leading-relaxed text-muted">
                        <input
                          type="checkbox"
                          required
                          checked={form.consent}
                          onChange={(e) => updateField('consent', e.target.checked)}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-evangile-600"
                        />
                        <span>
                          J’accepte d’être recontacté(e) par l’église au sujet de cette demande.{' '}
                          <button
                            type="button"
                            onClick={() => onNavigate('confidentialite')}
                            className="text-cream underline decoration-cream/30 underline-offset-4 hover:decoration-cream"
                          >
                            Politique de confidentialité
                          </button>
                        </span>
                      </label>

                      {/* Champ piège : invisible pour les humains et les lecteurs d’écran */}
                      <div className="absolute left-[-9999px] top-auto h-px w-px overflow-hidden" aria-hidden="true">
                        <label htmlFor="visit-website">Site web</label>
                        <input
                          id="visit-website"
                          name="website"
                          type="text"
                          tabIndex={-1}
                          autoComplete="off"
                          value={website}
                          onChange={(e) => setWebsite(e.target.value)}
                        />
                      </div>

                      {formError && (
                        <p
                          id="visit-form-error"
                          role="alert"
                          className="border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm leading-relaxed text-red-300"
                        >
                          {formError}
                        </p>
                      )}

                      <button
                        type="submit"
                        disabled={sending}
                        aria-busy={sending}
                        className="btn-primary self-start"
                      >
                        {sending ? (
                          <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                        ) : (
                          <Send className="h-4 w-4" />
                        )}
                        {sending ? 'Envoi…' : 'Envoyer ma demande'}
                      </button>
                    </form>
                  )}
                </div>
              </RevealSection>
            </div>
          </div>
        </section>

        <FaqReassurance
          label="Avant de venir"
          title="Questions fréquentes"
          intro="Les réponses aux questions que l’on nous pose le plus souvent avant une première visite."
          items={FAQ_ITEMS_DEFAULT}
          reassuranceLabel="En venant chez nous"
          points={FAQ_REASSURANCE_DEFAULT}
          faithLink={{
            label: 'Une question de foi ? Découvrir notre doctrine',
            onClick: () => onNavigate('doctrine'),
          }}
        />
      </main>

      <div className="footer-spacer" />
      <SiteFooter onNavigate={onNavigate} theme={colorMode} onToggleTheme={toggleColorMode} />
      <MobileNav onNavigate={onNavigate} active="premiere-visite" />
    </div>
  );
}
