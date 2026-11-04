import { useEffect } from 'react';
import { useDynamicTheme } from '../contexts/DynamicTheme';
import { UniversalHero } from '../components/UniversalHero';
import { SiteHeader } from '../components/SiteHeader';
import { SiteFooter } from '../components/SiteFooter';
import { MobileNav } from '../components/MobileNav';
import { YouthFacebookSection } from '../components/YouthFacebookSection';
import { YouthLeadershipSection } from '../components/YouthLeadershipSection';
import { YouthEmissionSection } from '../components/YouthEmissionSection';
import { YouthTestimonials } from '../components/YouthTestimonials';
import { usePageContents } from '../lib/hooks/usePageContents';
import { getContent } from '../lib/supabase';
import { CHURCH } from '../lib/church';
import { YOUTH } from '../lib/youth';
import {
  ArrowRight, ArrowUpRight, BookOpen, Calendar, Clock, Heart, MapPin, Megaphone,
  Phone, Send, Users,
} from '../lib/icons';
import type { Page } from '../lib/navigation';

interface JeunessePageProps {
  onNavigate: (page: Page) => void;
}

const PILLARS = [
  {
    Icon: BookOpen,
    title: 'La Parole',
    text: "Un enseignement biblique et un partage qui enracinent la foi dans les réalités du quotidien.",
  },
  {
    Icon: Heart,
    title: 'La prière',
    text: "Un espace pour porter ensemble les sujets de la jeunesse et grandir dans la présence de Dieu.",
  },
  {
    Icon: Users,
    title: 'La communion',
    text: "Des liens fraternels qui font de la Génération Espoir une famille, pas seulement un rendez-vous.",
  },
] as const;

export function JeunessePage({ onNavigate }: JeunessePageProps) {
  const { colorMode, toggleColorMode } = useDynamicTheme();
  const cm = usePageContents('generation-espoir');
  const facebookUrl = getContent(cm, 'facebook', 'page_url', YOUTH.facebook);

  const newsItems = [1, 2, 3]
    .map((index) => ({
      date: getContent(cm, 'news', `item_${index}_date`, ''),
      title: getContent(cm, 'news', `item_${index}_title`, ''),
      text: getContent(cm, 'news', `item_${index}_text`, ''),
      link: getContent(cm, 'news', `item_${index}_link`, ''),
    }))
    .filter((item) => item.title);

  const leader = {
    photo: getContent(cm, 'team', 'leader_photo', ''),
    name: getContent(cm, 'team', 'leader_name', ''),
    role: getContent(cm, 'team', 'leader_role', 'Berger'),
    bio: getContent(cm, 'team', 'leader_bio', ''),
  };

  const teamMembers = [1, 2, 3, 4]
    .map((index) => ({
      photo: getContent(cm, 'team', `member_${index}_photo`, ''),
      name: getContent(cm, 'team', `member_${index}_name`, ''),
      role: getContent(cm, 'team', `member_${index}_role`, ''),
    }))
    .filter((member) => member.name || member.photo);

  const testimonials = [1, 2, 3, 4]
    .map((index) => ({
      quote: getContent(cm, 'testimonials', `item_${index}_quote`, ''),
      name: getContent(cm, 'testimonials', `item_${index}_name`, ''),
      role: getContent(cm, 'testimonials', `item_${index}_role`, ''),
      photo: getContent(cm, 'testimonials', `item_${index}_photo`, ''),
    }))
    .filter((item) => item.quote);

  useEffect(() => {
    const obs = new IntersectionObserver(
      (entries) => entries.forEach((entry) => {
        if (entry.isIntersecting) entry.target.classList.add('in');
      }),
      { threshold: 0.1 },
    );
    document.querySelectorAll('.reveal').forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, []);

  return (
    <div className="bg-bg min-h-screen mobile-bottom-pad">
      <SiteHeader activePage="jeunesse" onNavigate={onNavigate} />
      <MobileNav active="jeunesse" onNavigate={onNavigate} />

      <UniversalHero
        pageKey="generation-espoir"
        defaultBadge="La jeunesse de La Conquête"
        defaultTitle="Génération Espoir"
        defaultSubtitle="Une force pour aujourd'hui, l'avenir de l'église."
        bgImage="/church-photo-3.webp"
      />

      {/* ═══ QUI NOUS SOMMES ═══ */}
      <section className="px-4 py-16 md:py-24">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-12 lg:items-start">
          <div className="reveal lg:col-span-7">
            <p className="section-label">{getContent(cm, 'intro', 'label', 'Qui nous sommes')}</p>
            <h2 className="section-title mt-4">
              {getContent(cm, 'intro', 'title', "Une génération qui porte l'espérance")}
            </h2>
            <div className="rule-accent mt-6" />
            <p className="mt-6 text-[15px] leading-relaxed text-cream/80 sm:text-base">
              {getContent(
                cm,
                'intro',
                'text',
                "La Génération Espoir rassemble les jeunes de l'Église La Conquête autour de la Parole, de la prière et de la communion fraternelle. Elle se retrouve chaque samedi pour un culte qui lui est propre, dans la même vision que toute l'église.",
              )}
            </p>
            <p className="mt-4 text-[15px] leading-relaxed text-muted sm:text-base">
              {getContent(
                cm,
                'intro',
                'text_2',
                "Les jeunes ne sont pas seulement l'avenir de l'église : ils en sont une force présente, appelée à servir, à témoigner et à porter l'espérance là où ils vivent.",
              )}
            </p>
          </div>

          <aside className="reveal reveal-delay-1 lg:col-span-5">
            <div className="panel p-6 md:p-8">
              <p className="section-eyebrow">
                {getContent(cm, 'intro', 'meeting_label', 'Le rendez-vous')}
              </p>
              <p className="mt-3 font-serif text-3xl font-semibold text-cream">
                {getContent(cm, 'intro', 'meeting_day', YOUTH.meeting.day)}
              </p>
              <p className="mt-1 text-lg font-semibold text-evangile-600">
                {getContent(cm, 'intro', 'meeting_time', YOUTH.meeting.time)}
              </p>
              <p className="mt-2 text-sm text-muted">
                {getContent(
                  cm,
                  'intro',
                  'meeting_name',
                  `${YOUTH.meeting.label} — ${YOUTH.name}`,
                )}
              </p>
              <p className="mt-6 flex items-start gap-2 border-t border-line pt-5 text-sm text-muted">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-evangile-600" />
                <span>
                  {CHURCH.address.street}, {CHURCH.address.landmark}
                  <br />
                  {CHURCH.address.city}, {CHURCH.address.country}
                </span>
              </p>
              <button
                onClick={() => onNavigate('contact')}
                className="btn-primary mt-6 w-full justify-center"
              >
                {getContent(cm, 'intro', 'cta_text', 'Rejoindre la Génération Espoir')}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </aside>
        </div>
      </section>

      {/* ═══ CE QUI NOUS RASSEMBLE ═══ */}
      <section className="px-4 pb-16 md:pb-24">
        <div className="mx-auto max-w-6xl">
          <div className="reveal">
            <p className="section-label">{getContent(cm, 'pillars', 'label', 'Ce qui nous rassemble')}</p>
            <h2 className="section-title mt-4">
              {getContent(cm, 'pillars', 'title', 'Notre socle commun')}
            </h2>
            <div className="rule-accent mt-6" />
          </div>

          <div className="mt-10 grid gap-px border border-line bg-line sm:grid-cols-3">
            {PILLARS.map((pillar, i) => (
              <article
                key={pillar.title}
                className={`reveal reveal-delay-${i + 1} bg-bg-card p-6 md:p-8`}
              >
                <span className="inline-flex h-11 w-11 items-center justify-center border border-line text-evangile-600">
                  <pillar.Icon className="h-5 w-5" />
                </span>
                <h3 className="card-title mt-5">
                  {getContent(cm, 'pillars', `pillar_${i + 1}_title`, pillar.title)}
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-muted">
                  {getContent(cm, 'pillars', `pillar_${i + 1}_text`, pillar.text)}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ═══ LE RENDEZ-VOUS ═══ */}
      <section className="border-y border-line bg-bg-card px-4 py-16 md:py-24">
        <div className="mx-auto grid max-w-6xl gap-8 lg:grid-cols-12 lg:items-stretch">
          <figure className="reveal lg:col-span-5">
            <img
              src={getContent(cm, 'meeting', 'image', '/church-photo-1.webp')}
              alt=""
              aria-hidden="true"
              width={1080}
              height={1350}
              loading="lazy"
              decoding="async"
              className="photo-claro aspect-[4/5] w-full object-cover lg:h-full"
            />
          </figure>

          <div className="reveal reveal-delay-1 flex flex-col lg:col-span-7">
            <p className="section-label">{getContent(cm, 'meeting', 'label', 'Le culte de la jeunesse')}</p>
            <h2 className="section-title mt-4">
              {getContent(cm, 'meeting', 'title', `Chaque ${YOUTH.meeting.day.toLowerCase()}, la jeunesse se rassemble`)}
            </h2>
            <div className="rule-accent mt-6" />
            <p className="mt-6 max-w-2xl text-[15px] leading-relaxed text-cream/80 sm:text-base">
              {getContent(
                cm,
                'meeting',
                'text',
                "Louange, prière et enseignement : la Génération Espoir se retrouve chaque samedi de 14h30 à 17h00 pour vivre un culte adapté à sa génération, à l'adresse de l'église. L'entrée est libre.",
              )}
            </p>

            <dl className="mt-8 grid grid-cols-1 gap-px border border-line bg-line sm:grid-cols-2">
              <div className="bg-bg p-4">
                <dt className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
                  <Calendar className="h-3.5 w-3.5 text-evangile-600" /> Jour
                </dt>
                <dd className="mt-1 text-sm font-semibold text-cream">
                  {getContent(cm, 'meeting', 'day', YOUTH.meeting.day)}
                </dd>
              </div>
              <div className="bg-bg p-4">
                <dt className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
                  <Clock className="h-3.5 w-3.5 text-evangile-600" /> Horaire
                </dt>
                <dd className="mt-1 text-sm font-semibold text-cream">
                  {getContent(cm, 'meeting', 'time', YOUTH.meeting.time)}
                </dd>
              </div>
              <div className="bg-bg p-4">
                <dt className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
                  <Users className="h-3.5 w-3.5 text-evangile-600" /> Rendez-vous
                </dt>
                <dd className="mt-1 text-sm font-semibold text-cream">
                  {getContent(cm, 'meeting', 'name', YOUTH.meeting.label)}
                </dd>
              </div>
              <div className="bg-bg p-4">
                <dt className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
                  <MapPin className="h-3.5 w-3.5 text-evangile-600" /> Lieu
                </dt>
                <dd className="mt-1 text-sm font-semibold text-cream">
                  {CHURCH.address.street}, {CHURCH.address.landmark}
                </dd>
              </div>
            </dl>

            <div className="mt-8 flex flex-wrap gap-3 border-t border-line pt-6">
              <button onClick={() => onNavigate('activities')} className="btn-primary">
                {getContent(cm, 'meeting', 'cta_primary', 'Voir tous les cultes')}
                <ArrowRight className="h-4 w-4" />
              </button>
              <button onClick={() => onNavigate('contact')} className="btn-ghost">
                {getContent(cm, 'meeting', 'cta_secondary', 'Nous écrire')}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ═══ ACTUALITÉS & COMMUNICATIONS ═══ */}
      <section className="px-4 py-16 md:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="reveal max-w-2xl">
              <p className="section-label">
                {getContent(cm, 'news', 'label', 'Actualités & communications')}
              </p>
              <h2 className="section-title mt-4">
                {getContent(cm, 'news', 'title', 'La vie de la Génération Espoir')}
              </h2>
              <div className="rule-accent mt-6" />
              <p className="mt-4 text-sm leading-relaxed text-muted sm:text-base">
                {getContent(
                  cm,
                  'news',
                  'text',
                  "Les annonces, activités et communications de la jeunesse sont publiées ici.",
                )}
              </p>
            </div>
            <a
              href={facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-ghost reveal reveal-delay-1"
            >
              Suivre les annonces <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>

          {newsItems.length > 0 ? (
            <div className="mt-10 grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
              {newsItems.map((item, i) => (
                <article
                  key={`${item.title}-${i}`}
                  className={`reveal reveal-delay-${i + 1} flex h-full flex-col bg-bg-card p-6 md:p-7`}
                >
                  <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-evangile-600">
                    <Megaphone className="h-3.5 w-3.5" />
                    {item.date || 'Annonce'}
                  </div>
                  <h3 className="card-title mt-3">{item.title}</h3>
                  {item.text ? (
                    <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-muted">
                      {item.text}
                    </p>
                  ) : null}
                  {item.link ? (
                    <a
                      href={item.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-link mt-auto pt-5"
                    >
                      En savoir plus <ArrowUpRight className="h-4 w-4" />
                    </a>
                  ) : null}
                </article>
              ))}
            </div>
          ) : (
            <div className="panel reveal mt-10 p-6 md:p-8">
              <span className="inline-flex h-11 w-11 items-center justify-center border border-line text-evangile-600">
                <Megaphone className="h-5 w-5" />
              </span>
              <p className="mt-5 max-w-2xl text-sm leading-relaxed text-muted">
                Aucune annonce n'est publiée pour le moment. Les activités et communications de la
                jeunesse paraîtront ici ; en attendant, retrouvez-les sur la page Facebook
                officielle.
              </p>
              <a
                href={facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-link mt-5"
              >
                Ouvrir la page Facebook <ArrowUpRight className="h-4 w-4" />
              </a>
            </div>
          )}
        </div>
      </section>

      {/* ═══ UN JEUNE CONQUÉRANT PARLE ═══ */}
      <YouthEmissionSection
        label={getContent(cm, 'emission', 'label', 'L’émission de la jeunesse')}
        title={getContent(cm, 'emission', 'title', 'Un jeune conquérant parle')}
        intro={getContent(
          cm,
          'emission',
          'intro',
          "Une émission de 15 minutes portée par un jeune de La Conquête, relayée sur Facebook.",
        )}
        poster={getContent(cm, 'emission', 'poster', '')}
        episodeLabel={getContent(cm, 'emission', 'episode_label', 'Sujet de l’émission')}
        subject={getContent(cm, 'emission', 'subject', '')}
        description={getContent(cm, 'emission', 'description', '')}
        format={getContent(cm, 'emission', 'format', '15 minutes')}
        channel={getContent(cm, 'emission', 'channel', 'Facebook')}
        link={getContent(cm, 'emission', 'link', facebookUrl)}
        linkLabel={getContent(cm, 'emission', 'link_label', 'Voir l’émission sur Facebook')}
        placeholder={getContent(
          cm,
          'emission',
          'placeholder',
          "Le sujet et la description de la prochaine émission seront publiés ici.",
        )}
        posterPlaceholder={getContent(
          cm,
          'emission',
          'poster_placeholder',
          "L’affiche de l’émission sera publiée ici.",
        )}
      />

      {/* ═══ ÉQUIPE DIRIGEANTE ═══ */}
      <YouthLeadershipSection
        label={getContent(cm, 'team', 'label', 'Équipe dirigeante')}
        title={getContent(cm, 'team', 'title', 'Ceux qui portent la jeunesse')}
        intro={getContent(
          cm,
          'team',
          'text',
          "Le berger de la Génération Espoir et son équipe accompagnent les jeunes de La Conquête dans la Parole, la prière et le service.",
        )}
        leader={leader}
        members={teamMembers}
        onContact={() => onNavigate('contact')}
      />

      {/* ═══ TÉMOIGNAGES ═══ */}
      <YouthTestimonials
        label={getContent(cm, 'testimonials', 'label', 'Témoignages')}
        title={getContent(cm, 'testimonials', 'title', 'Ce que Dieu fait parmi les jeunes')}
        intro={getContent(
          cm,
          'testimonials',
          'intro',
          "Des jeunes de la Génération Espoir racontent ce que Dieu a fait dans leur vie.",
        )}
        items={testimonials}
        emptyText={getContent(
          cm,
          'testimonials',
          'empty_text',
          "Les témoignages des jeunes de la Génération Espoir seront publiés ici.",
        )}
      />

      {/* ═══ FACEBOOK ═══ */}
      <YouthFacebookSection
        label={getContent(cm, 'facebook', 'label', 'Sur Facebook · Page officielle')}
        title={getContent(cm, 'facebook', 'title', 'La Génération Espoir en ligne')}
        intro={getContent(
          cm,
          'facebook',
          'text',
          "Les publications de la page officielle de la Génération Espoir : informations, photos et temps forts de la jeunesse de La Conquête.",
        )}
        pageUrl={facebookUrl}
      />

      {/* ═══ CTA ═══ */}
      <section className="px-4 py-16 md:py-24">
        <div className="reveal mx-auto flex max-w-4xl flex-col items-start gap-8 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="section-eyebrow">{getContent(cm, 'cta', 'eyebrow', 'Nous rejoindre')}</p>
            <h2 className="section-title mt-4 text-[clamp(1.8rem,3.4vw,2.5rem)]">
              {getContent(cm, 'cta', 'title', 'Venez grandir avec nous')}
            </h2>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-muted">
              {getContent(
                cm,
                'cta',
                'text',
                "La Génération Espoir se retrouve chaque samedi à La Conquête. Écrivez-nous : nous vous accueillons.",
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button onClick={() => onNavigate('contact')} className="btn-primary">
              {getContent(cm, 'cta', 'primary_text', 'Nous écrire')}
              <Send className="h-4 w-4" />
            </button>
            <a href={CHURCH.phone.href} className="btn-ghost">
              <Phone className="h-4 w-4" /> {CHURCH.phone.display}
            </a>
          </div>
        </div>
      </section>

      <div className="footer-spacer" />
      <SiteFooter theme={colorMode} onToggleTheme={toggleColorMode} onNavigate={onNavigate} />
    </div>
  );
}
