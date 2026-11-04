import { ArrowUpRight, Calendar, Clock, Facebook, MapPin } from '../lib/icons';
import { CHURCH } from '../lib/church';
import { YOUTH } from '../lib/youth';
import { useReveal } from '../lib/hooks';
import { FacebookPagePlugin } from './FacebookPagePlugin';

interface YouthFacebookSectionProps {
  label: string;
  title: string;
  intro: string;
  pageUrl?: string;
}

/**
 * Page officielle de la Génération Espoir sur Facebook.
 * Le cadre est le plugin Page officiel : contenu public, sans jeton ni
 * approbation Meta. Sa hauteur suit la carte rendue par Facebook, dont le
 * fil est actuellement vide côté plateforme (même sur les pages de Meta).
 */
export function YouthFacebookSection({
  label,
  title,
  intro,
  pageUrl = YOUTH.facebook,
}: YouthFacebookSectionProps) {
  const { ref, visible } = useReveal();

  return (
    <section
      ref={ref}
      className={`reveal ${visible ? 'in' : ''} border-y border-line bg-bg-card`}
      aria-label="La Génération Espoir sur Facebook"
    >
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 md:py-24 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-evangile-500">
              <Facebook className="h-4 w-4" />
              {label}
            </div>
            <h2 className="section-title mt-4">{title}</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">{intro}</p>
          </div>
          <a
            href={pageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-ghost"
          >
            <Facebook className="h-4 w-4" /> Ouvrir la page
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>

        <div className="mt-10 grid gap-px border border-line bg-line lg:grid-cols-12">
          <div className="flex flex-col bg-bg p-6 sm:p-8 lg:col-span-6 lg:justify-center">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="section-eyebrow">Sur Facebook</p>
              <a
                href={pageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-semibold uppercase tracking-[0.16em] text-evangile-600 transition-colors hover:text-evangile-500"
              >
                Tout voir sur Facebook
              </a>
            </div>

            <div className="mx-auto mt-4 w-full max-w-[500px] border border-line bg-bg-elevated p-2">
              <FacebookPagePlugin
                href={pageUrl}
                title={`Page Facebook officielle de ${YOUTH.name}`}
                height={240}
              />
            </div>

            <p className="mx-auto mt-3 w-full max-w-[500px] text-xs leading-relaxed text-muted">
              Carte officielle Facebook. Si elle ne s’affiche pas,{' '}
              <a
                href={pageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-line underline-offset-4 transition-colors hover:text-cream"
              >
                ouvrez la page
              </a>
              .
            </p>
          </div>

          <div className="flex flex-col gap-px bg-line lg:col-span-6">
            <article className="flex flex-1 gap-4 bg-bg p-5 md:p-6">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center border border-line text-evangile-600">
                <Facebook className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="section-eyebrow">Page officielle</p>
                <h3 className="card-title mt-1 text-lg">{YOUTH.name}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  Publications, photos et temps forts de la jeunesse de La Conquête.
                </p>
                <a
                  href={pageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-link mt-3"
                >
                  Suivre la page <ArrowUpRight className="h-4 w-4" />
                </a>
              </div>
            </article>

            <article className="flex flex-1 gap-4 bg-bg p-5 md:p-6">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center border border-line text-evangile-600">
                <Calendar className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="section-eyebrow">Rendez-vous</p>
                <h3 className="card-title mt-1 text-lg">{YOUTH.meeting.day}</h3>
                <p className="mt-2 flex items-center gap-2 text-sm text-muted">
                  <Clock className="h-4 w-4 text-evangile-600" />
                  {YOUTH.meeting.time}
                </p>
                <p className="mt-1 text-sm text-muted">{YOUTH.meeting.label}</p>
              </div>
            </article>

            <article className="flex flex-1 gap-4 bg-bg p-5 md:p-6">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center border border-line text-evangile-600">
                <MapPin className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="section-eyebrow">Nous trouver</p>
                <h3 className="card-title mt-1 text-lg">La Conquête</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  {CHURCH.address.street}
                  <br />
                  {CHURCH.address.landmark}
                  <br />
                  {CHURCH.address.city}, {CHURCH.address.country}
                </p>
              </div>
            </article>
          </div>
        </div>
      </div>
    </section>
  );
}
