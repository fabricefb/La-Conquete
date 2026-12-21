import { useMemo } from 'react';
import { ArrowUpRight, Facebook } from '../lib/icons';
import { CHURCH } from '../lib/church';
import { facebookImage, useFacebookFeed } from '../lib/facebookFeed';
import { useReveal } from '../lib/hooks';

const dateFormatter = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

export function FacebookLatestSection({ limit = 3 }: { limit?: number }) {
  const { posts } = useFacebookFeed();
  const { ref, visible } = useReveal();
  const items = useMemo(() => posts.slice(0, limit), [posts, limit]);

  if (items.length === 0) return null;

  return (
    <section
      ref={ref}
      className={`reveal ${visible ? 'in' : ''} border-t border-line bg-bg-card/40`}
      aria-label="Dernières informations publiées sur Facebook"
    >
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 md:py-20 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-evangile-500">
              <Facebook className="h-4 w-4" />
              Dernières infos · Page Facebook
            </div>
            <h2 className="section-title mt-4">Les nouvelles de la page</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">
              Annonces, temps forts et informations publiés directement sur notre page
              Facebook. Chaque publication s'ouvre sur Facebook.
            </p>
          </div>
          <a
            href={CHURCH.social.facebook}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-ghost"
          >
            <Facebook className="h-4 w-4" /> Voir la page
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>

        <div className="mt-10 grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-3">
          {items.map((post, i) => (
            <a
              key={post.id}
              href={post.postUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`group flex h-full flex-col bg-bg transition-colors hover:bg-bg-elevated reveal-delay-${(i % 4) + 1}`}
            >
              {post.image ? (
                <div className="aspect-[16/10] overflow-hidden">
                  <img
                    src={facebookImage(post.image)}
                    alt=""
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                    loading="lazy"
                    decoding="async"
                  />
                </div>
              ) : null}
              <div className="flex flex-1 flex-col p-6">
                <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                  <Facebook className="h-3.5 w-3.5 text-evangile-500" />
                  <time dateTime={post.publishedAt}>
                    {post.publishedAt ? dateFormatter.format(new Date(post.publishedAt)) : 'Facebook'}
                  </time>
                </div>
                <p className="mt-3 line-clamp-4 text-sm leading-relaxed text-cream/90">
                  {post.excerpt}
                </p>
                <span className="mt-auto inline-flex items-center gap-1.5 pt-5 text-[11px] font-semibold uppercase tracking-[0.16em] text-evangile-600 transition-colors group-hover:text-evangile-500">
                  Lire sur Facebook
                  <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </span>
              </div>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}
