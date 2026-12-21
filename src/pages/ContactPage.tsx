import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { db, buildSettingsMap, buildContentMap, getContent } from '../lib/supabase';
import type { Location } from '../types';
import { useReveal } from '../lib/hooks';
import { useDynamicTheme } from '../contexts/DynamicTheme';
import { useToast } from '../contexts/ToastContext';
import { SiteHeader } from '../components/SiteHeader';
import { SiteFooter } from '../components/SiteFooter';
import { MobileNav } from '../components/MobileNav';
import { InteractiveMap } from '../components/InteractiveMap';
import { UniversalHero } from '../components/UniversalHero';
import { FaqReassurance } from '../components/home/FaqReassurance';
import { FAQ_ITEMS_DEFAULT, FAQ_REASSURANCE_DEFAULT } from '../lib/faq';
import { MapPin, Phone, Mail, Send, Navigation, ArrowRight } from '../lib/icons';
import { useServiceTimes } from '../lib/hooks/useServiceTimes';
import { CHURCH, churchSetting } from '../lib/church';
import { visibleSocialLinks } from '../lib/socials';
import { IconBox } from '../components/IconBox';
import type { Page } from '../lib/navigation';

// ─── Types ─────────────────────────────────────────────────────────
interface ContactPageProps {
  onNavigate: (page: Page) => void;
}

// ─── Static service times ─────────────────────────────────────────
// Source unique : src/lib/services.ts (aussi lue par le compte à rebours de l'accueil)

// ─── Reveal wrapper ───────────────────────────────────────────────
function RevealSection({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  const { ref, visible } = useReveal();
  return (
    <div ref={ref} className={`reveal ${visible ? 'in' : ''} ${className}`}>
      {children}
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────
export function ContactPage({ onNavigate }: ContactPageProps) {
  const { colorMode, toggleColorMode } = useDynamicTheme();
  const { addToast } = useToast();
  const serviceTimes = useServiceTimes();

  // ── Data state ─────────────────────────────────────────────────
  const [settingsMap, setSettingsMap] = useState<Record<string, string>>({});
  const [contentMap, setContentMap] = useState<Record<string, string>>({});
  const [locations, setLocations] = useState<Location[]>([]);
  const [selectedLocation, setSelectedLocation] = useState<Location | null>(null);

  // ── Form state ─────────────────────────────────────────────────
  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    visitorType: '' as '' | 'nouveau' | 'visiteur' | 'membre' | 'autre',
    subject: '',
    customSubject: '',
    message: '',
  });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [website, setWebsite] = useState('');
  const [formStartedAt, setFormStartedAt] = useState(() => Date.now());

  const SUBJECT_SUGGESTIONS = [
    'Demande de prière',
    'Demande de visite pastorale',
    'Conseil pastoral',
    'Baptême',
    'Mariage',
    'Rejoindre un département',
    'Information sur un culte',
    'Question sur l\'église',
    'Témoignage',
    'Autre',
  ];

  // ── Fetch settings on mount ────────────────────────────────────
  useEffect(() => {
    let cancelled = false;

    async function loadSettings() {
      try {
        const settings = await db.getSettings();
        if (!cancelled) {
          setSettingsMap(buildSettingsMap(settings));
        }
      } catch {
        // Silently fall back to defaults
      }
    }

    loadSettings();
    return () => {
      cancelled = true;
    };
  }, []);

  // ── Fetch locations on mount ───────────────────────────────────
  useEffect(() => {
    let cancelled = false;

    async function loadLocations() {
      try {
        const data = await db.getActiveLocations();
        if (!cancelled) {
          setLocations(data);
          const main = data.find((l) => l.is_main);
          setSelectedLocation(main ?? data[0] ?? null);
        }
      } catch {
        // Silently fail
      }
    }

    loadLocations();
    return () => {
      cancelled = true;
    };
  }, []);

  // ── Fetch page content (Autres pages → Contact) ────────────────
  useEffect(() => {
    let cancelled = false;

    db.getPageContents('contact')
      .then((rows) => {
        if (!cancelled) setContentMap(buildContentMap(rows));
      })
      .catch(() => {
        // Les fallbacks ci-dessous gardent la page lisible
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // ── Derived values — réglage admin prioritaire, sinon source unique ──
  const phone = churchSetting(settingsMap, 'phone', CHURCH.phone.display);
  const phoneHref = settingsMap['phone'] ? `tel:${phone.replace(/[^+\d]/g, '')}` : CHURCH.phone.href;
  const email = churchSetting(settingsMap, 'email', CHURCH.email);
  const address = churchSetting(settingsMap, 'address', CHURCH.address.street);
  const city = churchSetting(settingsMap, 'city', CHURCH.address.city);

  // ── Textes pilotés au back-office ─────────────────────────────
  const infoLabel = getContent(contentMap, 'info', 'label', 'Nous joindre');
  const infoTitle = getContent(contentMap, 'info', 'title', 'Nos coordonnées');
  const addressLabel = getContent(contentMap, 'info', 'address_label', 'Adresse');
  const infoPhoneLabel = getContent(contentMap, 'info', 'phone_label', 'Téléphone');
  const infoEmailLabel = getContent(contentMap, 'info', 'email_label', 'Email');
  const officeLabel = getContent(contentMap, 'info', 'office_label', 'Bureau pastoral');
  const officeText = getContent(
    contentMap,
    'info',
    'office_text',
    'Le bureau pastoral répond du lundi au vendredi, de 10h à 18h00.',
  );

  const formLabel = getContent(contentMap, 'form', 'heading_label', 'Nous écrire');
  const formTitle = getContent(contentMap, 'form', 'heading_title', 'Envoyez-nous un message');
  const formDescription = getContent(
    contentMap,
    'form',
    'description',
    'Les champs marqués d’un astérisque sont obligatoires.',
  );
  const visitorLabel = getContent(contentMap, 'form', 'visitor_label', 'Vous êtes');
  const nameLabel = getContent(contentMap, 'form', 'name_label', 'Nom complet');
  const formPhoneLabel = getContent(contentMap, 'form', 'phone_label', 'Téléphone');
  const formEmailLabel = getContent(contentMap, 'form', 'email_label', 'Adresse email');
  const subjectLabel = getContent(contentMap, 'form', 'subject_label', 'Sujet');
  const subjectPlaceholder = getContent(contentMap, 'form', 'subject_placeholder', 'Décrivez votre sujet…');
  const messageLabel = getContent(contentMap, 'form', 'message_label', 'Message');
  const messagePlaceholder = getContent(contentMap, 'form', 'message_placeholder', 'Votre message…');
  const submitText = getContent(contentMap, 'form', 'submit_text', 'Envoyer');
  const sendingText = getContent(contentMap, 'form', 'sending_text', 'Envoi…');
  const successTitle = getContent(contentMap, 'form', 'success_title', 'Message envoyé');
  const successText = getContent(
    contentMap,
    'form',
    'success_text',
    'Nous vous répondrons dans les plus brefs délais.',
  );
  const anotherText = getContent(contentMap, 'form', 'another_text', 'Envoyer un autre message');
  const subjectSuggestions = getContent(contentMap, 'form', 'subject_suggestions', SUBJECT_SUGGESTIONS.join(', '))
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const servicesLabel = getContent(contentMap, 'services', 'heading_label', 'Horaires');
  const servicesTitle = getContent(contentMap, 'services', 'heading_title', 'Nos cultes');
  const servicesDescription = getContent(
    contentMap,
    'services',
    'description',
    'Des rendez-vous réguliers pour grandir dans la foi et la communion fraternelle. Entrée libre.',
  );
  const todayLabel = getContent(contentMap, 'services', 'today_label', "Aujourd'hui");
  const servicesCta = getContent(contentMap, 'services', 'cta_text', 'Voir tous les rendez-vous');

  const mapLabel = getContent(contentMap, 'map', 'label', 'Nous trouver');
  const mapTitle = getContent(contentMap, 'map', 'title', 'Nos lieux de culte');
  const mapDescription = getContent(contentMap, 'map', 'description', '');
  const directionsText = getContent(contentMap, 'map', 'cta_text', 'Itinéraire');

  const faqLabel = getContent(contentMap, 'faq', 'label', 'Avant de venir');
  const faqTitle = getContent(contentMap, 'faq', 'title', 'Questions fréquentes');
  const faqIntro = getContent(
    contentMap,
    'faq',
    'intro',
    "Les réponses aux questions qu'on nous pose le plus souvent, sans détour.",
  );
  const faqItems = FAQ_ITEMS_DEFAULT
    .map((item, i) => ({
      q: getContent(contentMap, 'faq', `q${i + 1}`, item.q).trim(),
      a: getContent(contentMap, 'faq', `a${i + 1}`, item.a).trim(),
    }))
    .filter((item) => item.q && item.a);
  const reassuranceLabel = getContent(contentMap, 'faq', 'reassurance_label', 'Nos engagements');
  const reassurancePoints = FAQ_REASSURANCE_DEFAULT
    .map((point, i) => getContent(contentMap, 'faq', `point_${i + 1}`, point).trim())
    .filter(Boolean);
  const faithLinkLabel = getContent(
    contentMap,
    'faq',
    'faith_link_label',
    'Une question de foi ? Découvrir notre doctrine',
  );

  const socialLabel = getContent(contentMap, 'social', 'heading_label', 'Réseaux sociaux');
  const socialLinks = visibleSocialLinks(settingsMap);
  const todayWeekday = new Date(Date.now() + 120 * 60000).getUTCDay();

  // ── Form submission ────────────────────────────────────────────
  const handleSubmit = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      setFormError(null);

      /* Champ piège + délai minimal : on fait croire aux robots que l'envoi
         a réussi, sans écrire en base. */
      if (website.trim() !== '' || Date.now() - formStartedAt < 1500) {
        setSent(true);
        return;
      }

      setSending(true);
      const subject = form.subject === 'Autre' ? form.customSubject : form.subject;

      try {
        let handled = false;

        /* En production, le handler /api/contact filtre et limite le débit.
           En développement (ou si la Function n'est pas déployée), on garde
           l'insertion directe via le client Supabase. */
        try {
          const response = await fetch('/api/contact', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              name: form.name,
              phone: form.phone,
              email: form.email,
              visitorType: form.visitorType,
              subject,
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
              throw new Error(data.error || "L'envoi a échoué. Réessayez.");
            }
          }
        } catch (error) {
          if (handled) throw error;
        }

        if (!handled) {
          await db.submitContactMessage(
            form.name,
            form.phone,
            form.email || null,
            form.visitorType || null,
            subject,
            form.message,
          );
        }

        setSent(true);
        addToast('Votre message a été envoyé avec succès !', 'success');
        setForm({ name: '', phone: '', email: '', visitorType: '', subject: '', customSubject: '', message: '' });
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
    [form, addToast, website, formStartedAt],
  );

  const updateField = useCallback((field: string, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  }, []);

  return (
    <div className="min-h-screen bg-bg text-cream font-sans mobile-bottom-pad">
      <SiteHeader
        onNavigate={onNavigate}
        activePage="contact"
      />

      {/* ─── HERO ─── */}
      <UniversalHero pageKey="contact" defaultBadge="Contactez-nous" defaultTitle="Contact" defaultSubtitle="Que vous ayez une question, un témoignage ou souhaitiez en savoir plus, nous sommes là pour vous." />

      {/* ─── ACCÈS RAPIDE ─── */}
      <section className="border-b border-line bg-bg-card" aria-label="Accès rapide">
        <div className="mx-auto grid max-w-7xl gap-px bg-line sm:grid-cols-3">
          <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${address}, ${city}`)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex items-start gap-4 bg-bg-card p-5 transition-colors hover:bg-bg-elevated sm:p-6"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center border border-line text-evangile-600 transition-colors group-hover:border-evangile-600">
              <MapPin className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="person-role">{addressLabel}</span>
              <span className="mt-1.5 block truncate text-sm font-medium text-cream">{address}</span>
              <span className="mt-0.5 block text-xs text-muted">
                {city} · {directionsText}
              </span>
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
              <span className="person-role">{infoPhoneLabel}</span>
              <span className="mt-1.5 block text-sm font-medium text-cream">{phone}</span>
            </span>
          </a>

          <a
            href={`mailto:${email}`}
            className="group flex items-start gap-4 bg-bg-card p-5 transition-colors hover:bg-bg-elevated sm:p-6"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center border border-line text-evangile-600 transition-colors group-hover:border-evangile-600">
              <Mail className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="person-role">{infoEmailLabel}</span>
              <span className="mt-1.5 block break-all text-sm font-medium text-cream">{email}</span>
            </span>
          </a>
        </div>
      </section>

      {/* ─── CONTACT INFO + FORM ─── */}
      <section className="py-12 md:py-20 lg:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-12 lg:grid-cols-5">

            {/* ─── LEFT: Contact info ─── */}
            <RevealSection className="lg:col-span-2">
              <div className="flex flex-col gap-6">
                <div>
                  <p className="section-label">{infoLabel}</p>
                  <h2 className="section-title mt-4 text-[clamp(1.8rem,3.4vw,2.5rem)]">{infoTitle}</h2>
                  <div className="rule-accent mt-5" />
                </div>

                <div className="border border-line bg-bg-card">
                  <div className="flex items-start gap-4 border-b border-line p-5">
                    <IconBox pageKey="contact" elementId="info-mappin-icon" className="inline-flex h-10 w-10 shrink-0 items-center justify-center border border-line text-evangile-600">
                      <MapPin className="h-4 w-4" />
                    </IconBox>
                    <div>
                      <p className="person-role">{addressLabel}</p>
                      <p className="mt-2 text-sm leading-relaxed text-cream">{address}, {city}</p>
                      <p className="mt-1 text-xs text-muted">{CHURCH.address.landmark} · {CHURCH.address.country}</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-4 border-b border-line p-5">
                    <IconBox pageKey="contact" elementId="info-phone-icon" className="inline-flex h-10 w-10 shrink-0 items-center justify-center border border-line text-evangile-600">
                      <Phone className="h-4 w-4" />
                    </IconBox>
                    <div>
                      <p className="person-role">{infoPhoneLabel}</p>
                      <a href={phoneHref} className="mt-2 block text-sm text-cream transition-colors hover:text-evangile-600">
                        {phone}
                      </a>
                    </div>
                  </div>

                  <div className="flex items-start gap-4 p-5">
                    <IconBox pageKey="contact" elementId="info-mail-icon" className="inline-flex h-10 w-10 shrink-0 items-center justify-center border border-line text-evangile-600">
                      <Mail className="h-4 w-4" />
                    </IconBox>
                    <div>
                      <p className="person-role">{infoEmailLabel}</p>
                      <a href={`mailto:${email}`} className="mt-2 block break-all text-sm text-cream transition-colors hover:text-evangile-600">
                        {email}
                      </a>
                    </div>
                  </div>
                </div>

                <div className="panel p-5">
                  <p className="person-role">{officeLabel}</p>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{officeText}</p>
                  <a
                    href={phoneHref}
                    className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-cream transition-colors hover:text-evangile-600"
                  >
                    <Phone className="h-3.5 w-3.5 text-evangile-600" />
                    {phone}
                  </a>
                </div>

                {/* Social links */}
                {socialLinks.length > 0 && (
                  <div>
                    <p className="person-role">{socialLabel}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-px bg-line">
                      {socialLinks.map(({ href, label, Icon }) => (
                        <a
                          key={label}
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-2 bg-bg px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted transition-colors hover:bg-bg-elevated hover:text-evangile-600"
                        >
                          <Icon className="h-3.5 w-3.5" />
                          {label}
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </RevealSection>

            {/* ─── RIGHT: Contact form ─── */}
            <RevealSection className="lg:col-span-3 reveal-delay-1">
              <div className="panel p-6 md:p-8">
                <p className="section-label">{formLabel}</p>
                <h2 className="section-title mt-3 text-[clamp(1.8rem,3.4vw,2.5rem)]">{formTitle}</h2>
                {formDescription && (
                  <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted">{formDescription}</p>
                )}
                <div className="rule mt-5 mb-6" />

                {sent ? (
                  <div className="py-12 text-center" role="status" aria-live="polite">
                    <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center bg-evangile-600 text-white">
                      <Send className="h-6 w-6" />
                    </div>
                    <h3 className="section-title text-[clamp(1.6rem,3vw,2.25rem)]">
                      {successTitle}
                    </h3>
                    <p className="mt-2 text-muted">{successText}</p>
                    <button
                      onClick={() => {
                        setSent(false);
                        setFormError(null);
                        setFormStartedAt(Date.now());
                      }}
                      className="btn-ghost mt-6 text-sm px-5 py-2.5"
                    >
                      {anotherText}
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={handleSubmit}
                    className="relative flex flex-col gap-4"
                    aria-describedby={formError ? 'contact-form-error' : undefined}
                  >
                    {/* Type de visiteur — vrai groupe de radios pour les lecteurs d'écran */}
                    <fieldset>
                      <legend className="mb-1.5 block text-xs font-medium text-muted">
                        {visitorLabel} <span className="text-accent-400" aria-hidden="true">*</span>
                      </legend>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {[
                          { val: 'nouveau', label: 'Nouveau' },
                          { val: 'visiteur', label: 'Visiteur' },
                          { val: 'membre', label: 'Membre' },
                          { val: 'autre', label: 'Autre' },
                        ].map(opt => (
                          <label
                            key={opt.val}
                            className={`cursor-pointer rounded-xl border px-3 py-3 text-center text-xs font-medium transition-all ${
                              form.visitorType === opt.val
                                ? 'border-accent-400/50 bg-accent-400/10 text-accent-400'
                                : 'border-line text-muted hover:border-white/20 hover:text-cream'
                            }`}
                          >
                            <input
                              type="radio"
                              name="visitorType"
                              value={opt.val}
                              checked={form.visitorType === opt.val}
                              onChange={() => setForm(f => ({ ...f, visitorType: opt.val as typeof f.visitorType }))}
                              className="sr-only"
                              required
                            />
                            {opt.label}
                          </label>
                        ))}
                      </div>
                    </fieldset>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="contact-name" className="mb-1.5 block text-xs font-medium text-muted">
                          {nameLabel} <span className="text-accent-400" aria-hidden="true">*</span>
                        </label>
                        <input
                          id="contact-name"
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
                        <label htmlFor="contact-phone" className="mb-1.5 block text-xs font-medium text-muted">
                          {formPhoneLabel} <span className="text-accent-400" aria-hidden="true">*</span>
                        </label>
                        <input
                          id="contact-phone"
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
                    <div>
                      <label htmlFor="contact-email" className="mb-1.5 block text-xs font-medium text-muted">
                        {formEmailLabel} <span className="text-muted/50">(optionnel)</span>
                      </label>
                      <input
                        id="contact-email"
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
                    {/* Sujets suggérés + champ libre */}
                    <div>
                      <label htmlFor="contact-subject" className="mb-1.5 block text-xs font-medium text-muted">
                        {subjectLabel} <span className="text-accent-400" aria-hidden="true">*</span>
                      </label>
                      <div className="mb-2 flex flex-wrap gap-2">
                        {subjectSuggestions.map(s => (
                          <button
                            key={s}
                            type="button"
                            aria-pressed={form.subject === s}
                            onClick={() => setForm(f => ({ ...f, subject: s, customSubject: s === 'Autre' ? '' : s }))}
                            className={`rounded-lg border px-3 py-2.5 text-xs font-medium transition-all ${
                              form.subject === s
                                ? 'border-accent-400/50 bg-accent-400/10 text-accent-400'
                                : 'border-line text-muted hover:border-white/20 hover:text-cream'
                            }`}
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                      <input
                        id="contact-subject"
                        name="subject"
                        type="text"
                        required
                        autoComplete="off"
                        maxLength={160}
                        value={form.subject === 'Autre' ? form.customSubject : form.subject}
                        onChange={(e) => setForm(f => ({ ...f, subject: e.target.value, customSubject: e.target.value }))}
                        placeholder={subjectPlaceholder}
                        className="input-surface w-full px-4 py-3 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="contact-message" className="mb-1.5 block text-xs font-medium text-muted">
                        {messageLabel} <span className="text-accent-400" aria-hidden="true">*</span>
                      </label>
                      <textarea
                        id="contact-message"
                        name="message"
                        required
                        rows={4}
                        maxLength={5000}
                        autoComplete="off"
                        value={form.message}
                        onChange={(e) => updateField('message', e.target.value)}
                        placeholder={messagePlaceholder}
                        className="input-surface w-full resize-none px-4 py-3 text-sm"
                      />
                    </div>

                    {/* Champ piège : invisible pour les humains et les lecteurs d'écran */}
                    <div className="absolute left-[-9999px] top-auto h-px w-px overflow-hidden" aria-hidden="true">
                      <label htmlFor="contact-website">Site web</label>
                      <input
                        id="contact-website"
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
                        id="contact-form-error"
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
                      {sending ? sendingText : submitText}
                    </button>
                  </form>
                )}
              </div>
            </RevealSection>
          </div>
        </div>
      </section>

      {/* ─── SERVICE TIMES ─── */}
      <section className="border-y border-line bg-bg-card py-12 md:py-20 lg:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <RevealSection className="mb-12 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="section-label">{servicesLabel}</p>
              <h2 className="section-title mt-4">{servicesTitle}</h2>
              {servicesDescription && (
                <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted">{servicesDescription}</p>
              )}
              <div className="rule-accent mt-6" />
            </div>
            <button
              onClick={() => onNavigate('events')}
              className="btn-ghost shrink-0 self-start px-5 py-3 text-sm sm:self-auto"
            >
              {servicesCta}
              <ArrowRight className="h-4 w-4" />
            </button>
          </RevealSection>
          <div className="grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-4">
            {serviceTimes.map(({ day, service, time, weekday }, i) => {
              const isToday = weekday === todayWeekday;
              return (
                <RevealSection key={`${day}-${i}`} className={`reveal-delay-${i + 1}`}>
                  <div className={`h-full p-6 ${isToday ? 'bg-bg-elevated' : 'bg-bg-card'}`}>
                    <div className="flex items-start justify-between gap-3">
                      <span className="block h-1 w-10 bg-evangile-600" />
                      {isToday && (
                        <span className="border border-evangile-600 px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-evangile-600">
                          {todayLabel}
                        </span>
                      )}
                    </div>
                    <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.24em] text-evangile-600">{day}</p>
                    <h3 className="card-title mt-3">{service}</h3>
                    <p className="mt-2 text-sm text-muted">{time}</p>
                  </div>
                </RevealSection>
              );
            })}
          </div>
        </div>
      </section>

      {/* ─── AVANT DE VENIR (FAQ pratique) ─── */}
      {faqItems.length > 0 && (
        <FaqReassurance
          label={faqLabel}
          title={faqTitle}
          intro={faqIntro}
          items={faqItems}
          reassuranceLabel={reassuranceLabel}
          points={reassurancePoints}
          faithLink={{
            label: faithLinkLabel,
            onClick: () => onNavigate('doctrine'),
          }}
        />
      )}

      {/* ─── MAP SECTION ─── */}
      <section className="py-12 md:py-20 lg:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <RevealSection className="mb-12">
            <p className="section-label">{mapLabel}</p>
            <h2 className="section-title mt-4">{mapTitle}</h2>
            {mapDescription && (
              <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted">{mapDescription}</p>
            )}
            <div className="rule-accent mt-6" />
          </RevealSection>

          {locations.length > 0 && (
            <div className="grid gap-8 lg:grid-cols-3">
              {/* Location list (1/3) */}
              <RevealSection>
                <div className="flex flex-col gap-3">
                  {locations.map((loc) => (
                    <button
                      key={loc.id}
                      onClick={() => setSelectedLocation(loc)}
                      className={`border p-4 text-left transition-colors ${
                        selectedLocation?.id === loc.id
                          ? 'border-evangile-600 bg-bg-card'
                          : 'border-line hover:bg-bg-elevated'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <MapPin
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            selectedLocation?.id === loc.id ? 'text-evangile-600' : 'text-muted'
                          }`}
                        />
                        <div>
                          <p className="text-sm font-semibold text-cream">{loc.name}</p>
                          <p className="mt-1 text-xs text-muted">
                            {loc.address}, {loc.city}
                          </p>
                          {loc.service_times && (
                            <p className="mt-1 text-xs text-muted/70">{loc.service_times}</p>
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </RevealSection>

              {/* Interactive map (2/3) */}
              <RevealSection className="lg:col-span-2 reveal-delay-1">
                <InteractiveMap
                  locations={locations}
                  onSelect={setSelectedLocation}
                  className="h-[300px] sm:h-[400px] md:h-[500px]"
                />
              </RevealSection>
            </div>
          )}

          {/* Selected location detail */}
          {selectedLocation && (
            <RevealSection className="mt-8">
              <div className="panel flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center border border-line text-evangile-600">
                    <MapPin className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="card-title text-xl">
                      {selectedLocation.name}
                    </h3>
                    <p className="mt-1 text-sm text-muted">
                      {selectedLocation.address}, {selectedLocation.city}
                      {selectedLocation.country ? `, ${selectedLocation.country}` : ''}
                    </p>
                    {selectedLocation.pastor_name && (
                      <p className="mt-1 text-xs text-muted/70">
                        Pasteur : {selectedLocation.pastor_name}
                      </p>
                    )}
                    {selectedLocation.phone && (
                      <a
                        href={`tel:${selectedLocation.phone}`}
                        className="mt-1 flex items-center gap-1.5 text-xs text-muted transition-colors hover:text-evangile-600"
                      >
                        <Phone className="h-3 w-3" />
                        {selectedLocation.phone}
                      </a>
                    )}
                  </div>
                </div>
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
                    `${selectedLocation.address}, ${selectedLocation.city}`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-ghost shrink-0 px-5 py-3 text-sm"
                >
                  <Navigation className="h-4 w-4" />
                  {directionsText}
                </a>
              </div>
            </RevealSection>
          )}
        </div>
      </section>

      <div className="footer-spacer" />
      <SiteFooter
        onNavigate={onNavigate}
        theme={colorMode}
        onToggleTheme={toggleColorMode}
      />
      <MobileNav
        onNavigate={onNavigate}
        active="contact"
      />
    </div>
  );
}