import { useMemo, type ReactNode } from 'react';
import { ArrowRight, Facebook, Play, Youtube } from '../../lib/icons';
import { YOUTUBE_CHANNEL } from '../../lib/teachings';
import { useLiveTeachings } from '../../lib/liveTeachings';
import { facebookImage, useFacebookFeed } from '../../lib/facebookFeed';
import { CHURCH } from '../../lib/church';
import type { Page } from '../../lib/navigation';

interface MessageItem {
  id: string;
  title: string;
  publishedAt: string;
  thumbnail: string;
  url: string;
  label: string;
  source: 'facebook' | 'youtube';
  isLive?: boolean;
}

function formatDate(value: string): string {
  if (!value) return '';
  const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

function WatchLink({ item, className, children }: { item: MessageItem; className: string; children: ReactNode }) {
  return (
    <a href={item.url} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}

/** Vignette de repli lorsqu'une publication Facebook n'a pas de visuel. */
function ThumbFallback({ big = false }: { big?: boolean }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-bg-elevated text-evangile-600">
      <Play className={big ? 'h-10 w-10' : 'h-5 w-5'} />
    </div>
  );
}

export function RecentTeachings({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const { videos: facebookVideos, posts: facebookPosts } = useFacebookFeed();
  const { videos: youtubeVideos } = useLiveTeachings();

  // La page Facebook est le canal principal de l'église : ses vidéos passent
  // devant. Les publications avec visuel prennent le relais quand le flux ne
  // renvoie aucune vidéo, puis YouTube sert de secours si Facebook est vide.
  const facebookItems = useMemo<MessageItem[]>(() => {
    if (facebookVideos.length > 0) {
      return facebookVideos.slice(0, 6).map((video) => ({
        id: `fb-video-${video.id}`,
        title: video.title || video.description || 'Message publié sur Facebook',
        publishedAt: video.publishedAt,
        thumbnail: facebookImage(video.thumbnail),
        url: video.videoUrl,
        label: 'Page Facebook',
        source: 'facebook' as const,
        isLive: video.isLive,
      }));
    }
    return facebookPosts
      .filter((post) => post.image && (post.excerpt || post.message))
      .slice(0, 6)
      .map((post) => ({
        id: `fb-post-${post.id}`,
        title: post.excerpt || post.message,
        publishedAt: post.publishedAt,
        thumbnail: facebookImage(post.image),
        url: post.postUrl,
        label: 'Page Facebook',
        source: 'facebook' as const,
      }));
  }, [facebookVideos, facebookPosts]);

  const youtubeItems = useMemo<MessageItem[]>(
    () =>
      youtubeVideos.slice(0, 6).map((video) => ({
        id: `yt-${video.id}`,
        title: video.title,
        publishedAt: video.publishedAt,
        thumbnail: video.thumbnail,
        url: video.videoUrl,
        label: YOUTUBE_CHANNEL.label,
        source: 'youtube' as const,
      })),
    [youtubeVideos],
  );

  const items = facebookItems.length > 0 ? facebookItems : youtubeItems;
  const [featured, ...rest] = items;
  const showYoutubeBand = facebookItems.length > 0 && youtubeItems.length > 0;

  if (!featured) return null;

  return (
    <section aria-label="Messages récents" className="border-y border-line bg-bg-card py-16 md:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-6 border-b border-line pb-8 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-4">
              <span className="rule-accent" />
              <p className="section-eyebrow">Enseignements</p>
            </div>
            <h2 className="section-title mt-4">Messages récents</h2>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted">
              Retrouvez les prédications, méditations et enseignements de nos cultes,
              publiés en priorité sur notre page Facebook.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 sm:flex-col sm:items-end">
            <a
              href={CHURCH.social.facebook}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-link shrink-0"
            >
              <Facebook className="h-4 w-4" />
              Notre page Facebook
            </a>
            <button
              type="button"
              onClick={() => onNavigate('predications')}
              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap border border-line px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-cream transition-colors duration-200 hover:border-evangile-600/60 hover:text-evangile-400"
            >
              Tous les enseignements
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="mt-8 grid gap-6 lg:h-[31rem] lg:grid-cols-12">
          <WatchLink
            item={featured}
            className="group flex h-full flex-col border border-line bg-bg transition-colors hover:border-white/25 lg:col-span-7"
          >
            <div className="relative aspect-[16/10] overflow-hidden lg:aspect-auto lg:min-h-0 lg:flex-1">
              {featured.thumbnail ? (
                <img
                  src={featured.thumbnail}
                  alt=""
                  className="photo-claro-strong photo-hover-clear absolute inset-0 h-full w-full object-cover transition-[transform,filter] duration-700 group-hover:scale-105"
                  loading="lazy"
                />
              ) : (
                <ThumbFallback big />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/35 to-transparent" />

              <span className="absolute left-0 top-0 inline-flex items-center gap-1.5 bg-evangile-600 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-white">
                {featured.source === 'youtube' ? (
                  <Youtube className="h-3.5 w-3.5" />
                ) : (
                  <Facebook className="h-3.5 w-3.5" />
                )}
                {featured.isLive ? 'En direct' : featured.source === 'youtube' ? 'YouTube' : 'Facebook'}
              </span>

              <span className="absolute inset-0 flex items-center justify-center">
                <span className="flex h-16 w-16 items-center justify-center border border-white/40 bg-ink-950/50 text-white transition-colors group-hover:border-white group-hover:bg-ink-950/75">
                  <Play className="ml-0.5 h-6 w-6" />
                </span>
              </span>
            </div>

            <div className="p-5 sm:p-6">
              <div className="flex items-center gap-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
                <span className="h-1.5 w-1.5 bg-evangile-600" />
                <span>{formatDate(featured.publishedAt) || 'Facebook'}</span>
              </div>
              <h3 className="mt-3 line-clamp-3 font-hero text-3xl uppercase leading-[0.95] text-cream transition-colors group-hover:text-evangile-400 sm:text-4xl">
                {featured.title}
              </h3>
              <div className="mt-3 flex items-center justify-between gap-4">
                <p className="text-xs text-muted">{featured.label}</p>
                <span className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-evangile-500">
                  {featured.source === 'youtube' ? 'Regarder' : 'Ouvrir sur Facebook'}
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </div>
          </WatchLink>

          <div className="flex flex-col gap-px border border-line bg-line lg:col-span-5">
            {rest.map((item) => (
              <WatchLink
                key={item.id}
                item={item}
                className="group grid flex-1 grid-cols-[6.5rem_1fr] gap-4 bg-bg p-3 transition-colors hover:bg-bg-card-hover"
              >
                <div className="relative aspect-video overflow-hidden">
                  {item.thumbnail ? (
                    <img
                      src={item.thumbnail}
                      alt=""
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      loading="lazy"
                    />
                  ) : (
                    <ThumbFallback />
                  )}
                  <span className="absolute inset-0 flex items-center justify-center bg-ink-950/35">
                    <Play className="h-4 w-4 text-white" />
                  </span>
                </div>

                <div className="flex min-w-0 flex-col justify-center">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
                    {item.isLive ? 'En direct' : formatDate(item.publishedAt) || 'Facebook'}
                  </p>
                  <h4 className="mt-1 line-clamp-2 text-sm font-semibold leading-snug text-cream transition-colors group-hover:text-evangile-400">
                    {item.title}
                  </h4>
                  <p className="mt-1 text-[11px] text-muted">{item.label}</p>
                </div>
              </WatchLink>
            ))}
          </div>
        </div>

        {showYoutubeBand && (
          <div className="mt-6 flex flex-col gap-4 border border-line bg-bg px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <Youtube className="h-5 w-5 shrink-0 text-evangile-500" />
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
                  Aussi sur YouTube
                </p>
                <p className="mt-0.5 text-sm font-semibold text-cream">{YOUTUBE_CHANNEL.handle}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {youtubeItems.slice(0, 3).map((item) => (
                <a
                  key={item.id}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={item.title}
                  className="group relative block aspect-video w-20 overflow-hidden border border-line bg-bg-elevated"
                >
                  <img
                    src={item.thumbnail}
                    alt=""
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    loading="lazy"
                  />
                  <span className="absolute inset-0 flex items-center justify-center bg-ink-950/30">
                    <Play className="h-3 w-3 text-white" />
                  </span>
                </a>
              ))}
              <a
                href={YOUTUBE_CHANNEL.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 border border-line px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-cream transition-colors hover:border-evangile-600/60 hover:text-evangile-400"
              >
                Voir la chaîne
                <ArrowRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
