import { ArrowUpRight, Clock3, Facebook, Mic } from '../lib/icons';
import { useReveal } from '../lib/hooks';

interface YouthEmissionSectionProps {
  label: string;
  title: string;
  intro: string;
  poster: string;
  episodeLabel: string;
  subject: string;
  description: string;
  format: string;
  channel: string;
  link: string;
  linkLabel: string;
  placeholder: string;
  posterPlaceholder: string;
}

/**
 * Émission « Un jeune conquérant parle » : l'affiche à gauche, le sujet
 * exploité et sa description à droite. Le répertoire des épisodes viendra
 * s'ajouter ici sans changer la mise en page.
 */
export function YouthEmissionSection({
  label,
  title,
  intro,
  poster,
  episodeLabel,
  subject,
  description,
  format,
  channel,
  link,
  linkLabel,
  placeholder,
  posterPlaceholder,
}: YouthEmissionSectionProps) {
  const { ref, visible } = useReveal();

  return (
    <section
      ref={ref}
      className={`reveal ${visible ? 'in' : ''} border-y border-line bg-bg-card`}
      aria-label="Un jeune conquérant parle"
    >
      <div className="mx-auto max-w-6xl px-4 py-16 md:py-24">
        <div className="reveal max-w-2xl">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-evangile-500">
            <Mic className="h-4 w-4" />
            {label}
          </div>
          <h2 className="section-title mt-4">{title}</h2>
          <div className="rule-accent mt-6" />
          {intro ? (
            <p className="mt-4 text-sm leading-relaxed text-muted sm:text-base">{intro}</p>
          ) : null}
        </div>

        <div className="mt-10 grid gap-px border border-line bg-line lg:grid-cols-12">
          <figure className="reveal relative bg-bg lg:col-span-5">
            {poster ? (
              <img
                src={poster}
                alt={`Affiche de l’émission ${title}`}
                width={1080}
                height={1350}
                loading="lazy"
                decoding="async"
                className="photo-claro aspect-[4/5] w-full object-cover lg:h-full"
              />
            ) : (
              <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-4 bg-bg-elevated p-8 text-center lg:aspect-auto lg:min-h-[26rem]">
                <span className="inline-flex h-14 w-14 items-center justify-center border border-line text-evangile-600">
                  <Mic className="h-6 w-6" />
                </span>
                <p className="max-w-xs text-sm leading-relaxed text-muted">{posterPlaceholder}</p>
              </div>
            )}
            {format ? (
              <span className="absolute left-4 top-4 inline-flex items-center gap-1.5 bg-evangile-600 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-white">
                <Clock3 className="h-3.5 w-3.5" /> {format}
              </span>
            ) : null}
          </figure>

          <div className="reveal reveal-delay-1 flex flex-col bg-bg p-6 md:p-10 lg:col-span-7">
            <p className="section-eyebrow">{episodeLabel}</p>

            {subject ? (
              <h3 className="mt-3 font-serif text-2xl font-semibold leading-tight text-cream sm:text-[1.75rem]">
                {subject}
              </h3>
            ) : null}

            <p className="mt-4 max-w-2xl whitespace-pre-line text-[15px] leading-relaxed text-cream/80 sm:text-base">
              {description || placeholder}
            </p>

            <div className="mt-auto flex flex-wrap items-center gap-3 border-t border-line pt-6">
              {channel ? (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                  <Facebook className="h-3.5 w-3.5 text-evangile-600" /> {channel}
                </span>
              ) : null}
              {link ? (
                <a
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary ml-auto"
                >
                  {linkLabel}
                  <ArrowUpRight className="h-4 w-4" />
                </a>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
