/* ═══════════════════════════════════════════════════════════════════
   QUESTIONS FRÉQUENTES + RÉASSURANCE
   Section éditoriale réutilisée par la page Contact : à gauche les
   engagements vérifiables de l'église, à droite les questions que se
   posent réellement les visiteurs. Textes pilotés au back-office.
   ═══════════════════════════════════════════════════════════════════ */

import { ArrowRight } from '../../lib/icons';

export interface FaqItem {
  q: string;
  a: string;
}

export function FaqReassurance({
  label,
  title,
  intro,
  items,
  reassuranceLabel,
  points,
  faithLink,
}: {
  label: string;
  title: string;
  intro: string;
  items: FaqItem[];
  reassuranceLabel: string;
  points: string[];
  faithLink?: { label: string; onClick: () => void };
}) {
  return (
    <section id="faq" aria-label="Questions fréquentes" className="border-t border-line bg-bg-card py-16 md:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.25fr)] lg:gap-20">
          <div className="lg:sticky lg:top-24 lg:self-start">
            <div className="flex items-center gap-4">
              <span className="rule-accent" />
              <p className="section-eyebrow">{label}</p>
            </div>
            <h2 className="section-title mt-4">{title}</h2>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-muted">{intro}</p>

            <div className="mt-10 border-t border-line">
              <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.24em] text-muted">
                {reassuranceLabel}
              </p>
              <ul className="mt-4 space-y-0">
                {points.map((point, i) => (
                  <li
                    key={`${i}-${point}`}
                    className="flex items-start gap-4 border-b border-line py-3 text-[13.5px] leading-relaxed text-cream/85"
                  >
                    <span className="mt-[7px] h-px w-5 shrink-0 bg-evangile-600" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>

              {faithLink && (
                <button
                  type="button"
                  onClick={faithLink.onClick}
                  className="mt-6 inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-evangile-500 transition-colors hover:text-evangile-400"
                >
                  {faithLink.label}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="border-t border-line">
            {items.map((item, i) => (
              <details key={`${i}-${item.q}`} className="faq-item group border-b border-line">
                <summary className="flex cursor-pointer list-none items-start justify-between gap-6 py-5 text-left">
                  <span className="flex items-start gap-4">
                    <span className="mt-0.5 font-hero text-sm leading-none text-evangile-600">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="text-[15px] font-medium leading-snug text-cream">{item.q}</span>
                  </span>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="faq-plus mt-0.5 h-4 w-4 shrink-0 text-muted transition-transform duration-300"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </summary>
                <p className="pb-5 pl-9 pr-2 text-sm leading-relaxed text-muted">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
