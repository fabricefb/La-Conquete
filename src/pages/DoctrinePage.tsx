import { useEffect, useState } from 'react';
import { useDynamicTheme } from '../contexts/DynamicTheme';
import { UniversalHero } from '../components/UniversalHero';
import { SiteHeader } from '../components/SiteHeader';
import { SiteFooter } from '../components/SiteFooter';
import { MobileNav } from '../components/MobileNav';
import {
  BookOpen, Heart, Shield, ArrowRight, Quote, Church, Send, Users,
} from '../lib/icons';
import type { Page } from '../lib/navigation';
import { db, buildContentMap, getContent } from '../lib/supabase';
import { CHURCH } from '../lib/church';

/* Contenus réellement publiés par l'église : vision, mission et valeurs.
   Aucune confession de foi n'est inventée — la section « Ce que nous
   croyons » reprend des déclarations déjà publiées, et les questions de
   foi restent masquées tant que le bureau pastoral ne les a pas saisies. */

const FALLBACK_VALUES = [
  { Icon: Heart, title: 'Foi', desc: "Nous croyons que rien n'est impossible à celui qui croit." },
  { Icon: Shield, title: 'Excellence', desc: 'Nous servons Dieu avec le meilleur de nous-mêmes.' },
  { Icon: Users, title: 'Unité', desc: "L'unité est notre force — un seul corps, un seul Esprit." },
  { Icon: Church, title: 'Service', desc: "Nous suivons l'exemple du Christ qui est venu pour servir." },
  { Icon: BookOpen, title: 'Intégrité', desc: "La transparence et l'honnêteté guident toutes nos actions." },
  { Icon: Heart, title: 'Amour', desc: "L'amour de Christ est le fondement de tout ce que nous faisons." },
] as const;

const FALLBACK_BELIEFS = [
  {
    title: 'La Parole de Dieu',
    text: "La Parole de Dieu est notre boussole. Elle guide nos pas, éclaire notre chemin et nous donne la force de conquérir chaque jour.",
    source: 'Pasteur Josué Romain Kazadi',
  },
  {
    title: 'Jésus-Christ et les âmes',
    text: 'Nous œuvrons au moyen de la Parole de Dieu, à gagner les âmes pour Jésus.',
    source: 'Notre mission',
  },
  {
    title: "L'Église en mission",
    text: 'Nous les équipons, les instruisons et les envoyons comme agents de transformation dans les nations.',
    source: 'Notre mission',
  },
] as const;

const MISSION_TEXT = "Nous œuvrons au moyen de la Parole de Dieu, à gagner les âmes pour Jésus. Nous les équipons, les instruisons et les envoyons comme agents de transformation dans les nations. Nous motivons et équipons également nos membres pour la conquête des terres.";

interface FaithQuestion {
  question: string;
  answer: string;
}

export function DoctrinePage({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const { colorMode, toggleColorMode } = useDynamicTheme();
  const [cm, setCm] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    db.getPageContents('doctrine')
      .then((contents) => setCm(buildContentMap(contents)))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const obs = new IntersectionObserver(
      (entries) => entries.forEach((e) => { if (e.isIntersecting) e.target.classList.add('in'); }),
      { threshold: 0.1 },
    );
    document.querySelectorAll('.reveal').forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [loading]);

  if (loading) {
    return (
      <div className="bg-bg min-h-screen flex items-center justify-center">
        <div className="text-muted animate-pulse text-lg">Chargement…</div>
      </div>
    );
  }

  const beliefs = FALLBACK_BELIEFS.map((belief, i) => ({
    title: getContent(cm, 'beliefs', `title_${i + 1}`, belief.title),
    text: getContent(cm, 'beliefs', `text_${i + 1}`, belief.text),
    source: getContent(cm, 'beliefs', `source_${i + 1}`, belief.source),
  })).filter((belief) => belief.title.trim() || belief.text.trim());

  const values = FALLBACK_VALUES.map((value, i) => ({
    ...value,
    title: getContent(cm, 'values', `title_${i + 1}`, value.title),
    desc: getContent(cm, 'values', `desc_${i + 1}`, value.desc),
  }));

  const faithQuestions: FaithQuestion[] = [];
  for (let i = 1; i <= 12; i += 1) {
    const question = getContent(cm, 'faith_faq', `q_${i}`, '').trim();
    const answer = getContent(cm, 'faith_faq', `a_${i}`, '').trim();
    if (question && answer) faithQuestions.push({ question, answer });
  }

  return (
    <div className="bg-bg min-h-screen mobile-bottom-pad">
      <SiteHeader activePage="doctrine" onNavigate={onNavigate} />
      <MobileNav active="doctrine" onNavigate={onNavigate} />

      <UniversalHero
        pageKey="doctrine"
        defaultBadge="Notre doctrine"
        defaultTitle="Ce que nous croyons"
        defaultSubtitle="Une communauté d’églises évangéliques et missionnaires, ancrée dans la Parole de Dieu."
        bgImage="/church-photo-2.webp"
      />

      {/* ═══ IDENTITÉ ═══ */}
      <section className="px-4 py-16 md:py-24">
        <div className="mx-auto max-w-5xl">
          <p className="reveal section-label">
            {getContent(cm, 'identity', 'heading_label', 'Notre identité')}
          </p>
          <h2 className="reveal reveal-delay-1 mt-6 font-hero text-[clamp(2.1rem,5vw,3.9rem)] uppercase leading-[0.98] tracking-[0.01em] text-cream">
            {getContent(cm, 'identity', 'heading_title', 'Une communauté d’églises évangéliques et missionnaires')}
          </h2>
          <div className="reveal reveal-delay-2 mt-8 grid gap-px bg-line sm:grid-cols-[1fr_auto]">
            <p className="bg-bg p-0 pr-6 text-[15px] leading-relaxed text-cream/80 sm:text-base">
              {getContent(cm, 'identity', 'text', MISSION_TEXT)}
            </p>
            <p className="mt-6 text-[11px] font-semibold uppercase tracking-[0.24em] text-evangile-600 sm:mt-0 sm:bg-bg sm:pl-6 sm:text-right">
              {getContent(cm, 'identity', 'reference', CHURCH.visionReference)}
            </p>
          </div>
        </div>
      </section>

      {/* ═══ CE QUE NOUS CROYONS ═══ */}
      {beliefs.length > 0 && (
        <section className="border-y border-line bg-bg-card px-4 py-16 md:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="reveal">
              <p className="section-label">Notre confession</p>
              <h2 className="section-title mt-4">Ce que nous croyons</h2>
              <div className="rule-accent mt-6" />
              <p className="mt-6 max-w-2xl text-sm leading-relaxed text-muted">
                Des convictions déjà publiées par l’église, qui fondent notre vie et notre mission.
              </p>
            </div>
            <div className="mt-10 grid gap-px bg-line sm:grid-cols-3">
              {beliefs.map((belief, i) => (
                <article key={belief.title} className={`reveal reveal-delay-${i + 1} bg-bg-card p-8`}>
                  <span className="stat-figure block text-[2.25rem] text-evangile-600/20">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <h3 className="card-title mt-4">{belief.title}</h3>
                  <p className="mt-3 text-sm leading-relaxed text-cream/75">« {belief.text} »</p>
                  {belief.source && (
                    <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
                      {belief.source}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ═══ VALEURS ═══ */}
      <section className="px-4 py-16 md:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="reveal">
            <p className="section-label">Ce qui nous guide</p>
            <h2 className="section-title mt-4">Nos valeurs</h2>
            <div className="rule-accent mt-6" />
          </div>
          <div className="mt-10 grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-3">
            {values.map((value, i) => (
              <div key={value.title} className={`reveal reveal-delay-${(i % 3) + 1} bg-bg p-6`}>
                <value.Icon className="h-5 w-5 text-evangile-600" />
                <h3 className="card-title mt-5 text-[1.25rem]">{value.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{value.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══ PSAUME 2:8 ═══ */}
      <section className="border-y border-line bg-bg-card px-4 py-16 md:py-20">
        <div className="reveal mx-auto max-w-4xl">
          <blockquote className="border-l-2 border-evangile-600 pl-6 md:pl-10">
            <p className="verse-quote text-[clamp(1.35rem,2.6vw,1.9rem)] leading-snug">
              « Demande-moi, et je te donnerai les nations pour héritage, les extrémités de la terre pour possession. »
            </p>
            <cite className="mt-5 block text-[11px] font-semibold uppercase not-italic tracking-[0.24em] text-evangile-600">
              Psaume 2:8
            </cite>
          </blockquote>
        </div>
      </section>

      {/* ═══ QUESTIONS DE FOI ═══ */}
      <section className="px-4 py-16 md:py-24">
        <div className="mx-auto max-w-4xl">
          <div className="reveal">
            <p className="section-label">
              {getContent(cm, 'faith_faq', 'heading_label', 'Questions de foi')}
            </p>
            <h2 className="section-title mt-4">
              {getContent(cm, 'faith_faq', 'heading_title', 'Vous vous posez une question ?')}
            </h2>
            <div className="rule-accent mt-6" />
          </div>

          {faithQuestions.length > 0 ? (
            <dl className="mt-10 divide-y divide-line border-y border-line">
              {faithQuestions.map((item) => (
                <div key={item.question} className="py-6">
                  <dt className="font-hero text-xl uppercase leading-tight tracking-[0.02em] text-cream">
                    {item.question}
                  </dt>
                  <dd className="mt-3 text-sm leading-relaxed text-muted">{item.answer}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="reveal mt-8 max-w-2xl text-sm leading-relaxed text-muted">
              La foi se vit aussi dans la conversation. Si une question vous habite — le salut,
              le baptême, la vie d’église ou la mission — écrivez au bureau pastoral : nous vous
              répondrons personnellement.
            </p>
          )}

          <div className="reveal mt-10 flex flex-wrap gap-3">
            <button onClick={() => onNavigate('contact')} className="btn-primary">
              <Quote className="h-4 w-4" />
              Poser une question
            </button>
            <button onClick={() => onNavigate('pasteurs')} className="btn-ghost">
              <Send className="h-4 w-4" />
              Notre leadership
            </button>
          </div>
        </div>
      </section>

      {/* ═══ CTA ═══ */}
      <section className="border-t border-line px-4 py-16 md:py-24">
        <div className="reveal mx-auto flex max-w-4xl flex-col items-start gap-8 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="section-eyebrow">
              {getContent(cm, 'cta', 'heading_label', 'Aller plus loin')}
            </p>
            <h2 className="section-title mt-4 text-[clamp(1.8rem,3.4vw,2.5rem)]">
              {getContent(cm, 'cta', 'heading_title', 'Cette doctrine se vit chaque jour')}
            </h2>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-muted">
              {getContent(cm, 'cta', 'text', 'Elle nous rassemble autour du Christ et nous envoie vers les nations, à Lubumbashi et au-delà.')}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button onClick={() => onNavigate('about')} className="btn-primary">
              Notre histoire <ArrowRight className="h-4 w-4" />
            </button>
            <button onClick={() => onNavigate('contact')} className="btn-ghost">Nous rejoindre</button>
          </div>
        </div>
      </section>

      <div className="footer-spacer" />
      <SiteFooter theme={colorMode} onToggleTheme={toggleColorMode} onNavigate={onNavigate} />
    </div>
  );
}
