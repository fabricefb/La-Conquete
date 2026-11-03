import { useState, useEffect } from 'react';
import { FileText, ArrowRight } from '../lib/icons';
import { IconBox } from '../components/IconBox';
import { UniversalHero } from '../components/UniversalHero';
import type { Page } from '../lib/navigation';
import { SiteHeader } from '../components/SiteHeader';
import { SiteFooter } from '../components/SiteFooter';
import { MobileNav } from '../components/MobileNav';
import { supabase } from '../lib/supabase';

interface CommuniquesPageProps {
  onNavigate: (page: Page) => void;
  openAuth?: (view?: 'login' | 'signup') => void;
}

interface Communique {
  id: string;
  title: string;
  date: string;
  excerpt: string;
  category: string;
}

interface LinkedCommunique extends Communique {
  content: string;
}

interface LinkRow {
  id: string;
  title: string;
  content: string | null;
  excerpt: string | null;
  category: string | null;
  published_at: string;
}

/* Lien partagé par le secrétariat : #communiques/<jeton> */
function getLinkToken(): string | null {
  const h = window.location.hash.replace('#', '').replace(/^\/+/, '');
  const [base, ...rest] = h.split('/');
  if (base !== 'communiques' || rest.length === 0) return null;
  return rest.join('/') || null;
}

export function CommuniquesPage({ onNavigate }: CommuniquesPageProps) {
  const [communiques, setCommuniques] = useState<Communique[]>([]);
  const [linked, setLinked] = useState<LinkedCommunique | null>(null);
  const [linkMissing, setLinkMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [token, setToken] = useState<string | null>(getLinkToken);

  useEffect(() => {
    const onHash = () => setToken(getLinkToken());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function fetchCommuniques() {
      try {
        if (token) {
          /* Le jeton est vérifié côté base (fonction SECURITY DEFINER) :
             un visiteur ne peut pas lister les liens des autres. */
          let row: LinkRow | null = null;

          const { data: rpcData, error: rpcError } = await supabase
            .rpc('get_communication_by_token', { p_token: token });
          if (!rpcError) {
            const rows = (Array.isArray(rpcData) ? rpcData : rpcData ? [rpcData] : []) as LinkRow[];
            row = rows[0] ?? null;
          } else {
            // Mode local ou script 34 pas encore exécuté : lecture directe.
            const { data, error } = await supabase
              .from('communications')
              .select('id,title,content,excerpt,category,published_at')
              .eq('link_token', token)
              .eq('is_active', true)
              .maybeSingle();
            if (error) row = null;
            else row = data as LinkRow | null;
          }

          if (cancelled) return;
          if (!row) setLinkMissing(true);
          else {
            setLinked({
              id: row.id,
              title: row.title,
              content: row.content ?? '',
              date: row.published_at,
              excerpt: row.excerpt ?? '',
              category: row.category ?? 'Général',
            });
          }
        } else {
          const { data, error } = await supabase
            .from('communications')
            .select('id,title,excerpt,category,published_at,expires_at')
            .eq('is_active', true)
            .eq('status', 'published')
            .in('audience', ['public', 'both'])
            .order('published_at', { ascending: false });
          if (!cancelled) {
            if (error) console.warn('Communiques fetch error:', error.message);
            const now = Date.now();
            const rows = (data ?? [])
              .filter((r: any) => !r.expires_at || new Date(r.expires_at).getTime() > now)
              .map((r: any) => ({
                id: r.id,
                title: r.title,
                date: r.published_at,
                excerpt: r.excerpt,
                category: r.category || 'Général',
              }));
            setCommuniques(rows);
          }
        }
      } catch {
        if (!cancelled) setLinkMissing(Boolean(token));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchCommuniques();
    return () => { cancelled = true; };
  }, [token]);

  const header = (
    <>
      <SiteHeader onNavigate={onNavigate} />
      <MobileNav onNavigate={onNavigate} active="communiques" />
    </>
  );

  const footer = (
    <>
      <div className="footer-spacer" />
      <SiteFooter onNavigate={onNavigate} />
    </>
  );

  /* ── Lien partagé : un seul communiqué ── */
  if (token) {
    return (
      <>
        {header}
        <div className="min-h-screen bg-bg">
          <UniversalHero
            pageKey="communiques"
            defaultBadge="Communiqué du secrétariat"
            defaultTitle="Communiqué"
            defaultSubtitle="Information transmise par le secrétariat de l’Église Évangélique La Conquête."
          />
          <section className="mx-auto max-w-3xl px-4 pb-24">
            {loading ? (
              <div className="glass rounded-2xl p-6 animate-pulse space-y-3">
                <div className="h-3 w-28 rounded bg-white/5" />
                <div className="h-5 w-3/4 rounded bg-white/5" />
                <div className="h-3 w-full rounded bg-white/5" />
                <div className="h-3 w-2/3 rounded bg-white/5" />
              </div>
            ) : linkMissing || !linked ? (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <IconBox pageKey="communiques" elementId="filetext-icon" className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-400/10">
                  <FileText className="h-7 w-7 text-accent-500" />
                </IconBox>
                <p className="mt-4 text-lg font-semibold text-cream">Lien indisponible</p>
                <p className="mt-1 max-w-md text-sm text-muted">
                  Ce communiqué a été retiré ou le lien est incomplet. Contactez le secrétariat.
                </p>
              </div>
            ) : (
              <article className="glass rounded-2xl p-6 md:p-8">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-accent-500">
                    {linked.category}
                  </span>
                  <span className="text-xs text-muted">
                    {new Date(linked.date).toLocaleDateString('fr-FR', {
                      day: 'numeric', month: 'long', year: 'numeric',
                    })}
                  </span>
                </div>
                <h1 className="mt-3 font-serif text-2xl font-semibold text-cream md:text-3xl">
                  {linked.title}
                </h1>
                {linked.excerpt && (
                  <p className="mt-3 text-sm italic text-cream/60">{linked.excerpt}</p>
                )}
                <p className="mt-5 whitespace-pre-line text-sm leading-relaxed text-cream/85">
                  {linked.content}
                </p>
              </article>
            )}
          </section>
        </div>
        {footer}
      </>
    );
  }

  /* ── Liste publique ── */
  return (
    <>
      {header}
      <div className="min-h-screen bg-bg">
        <UniversalHero
          pageKey="communiques"
          defaultBadge="Informations officielles"
          defaultTitle="Nos Communiqués"
          defaultSubtitle="Les annonces et communications officielles de l’Église Évangélique La Conquête."
        />

        <section className="mx-auto max-w-3xl px-4 pb-24">
          {loading ? (
            <div className="space-y-4">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="glass rounded-2xl p-6 animate-pulse">
                  <div className="flex items-start gap-4">
                    <div className="h-10 w-10 shrink-0 rounded-xl bg-white/5" />
                    <div className="flex-1 space-y-3">
                      <div className="h-3 w-28 rounded bg-white/5" />
                      <div className="h-5 w-3/4 rounded bg-white/5" />
                      <div className="h-3 w-full rounded bg-white/5" />
                      <div className="h-3 w-2/3 rounded bg-white/5" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : communiques.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <IconBox pageKey="communiques" elementId="filetext-icon" className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-400/10">
                <FileText className="h-7 w-7 text-accent-500" />
              </IconBox>
              <p className="mt-4 text-lg font-semibold text-cream">Aucun communiqué</p>
              <p className="mt-1 text-sm text-muted">
                Le secrétariat publiera ici les informations destinées au public.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {communiques.map((c) => (
                <div key={c.id} className="glass rounded-2xl p-6 transition-all duration-300 hover:bg-white/5 group">
                  <div className="flex items-start gap-4">
                    <IconBox pageKey="communiques" elementId="filetext-icon" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-400/10">
                      <FileText className="h-5 w-5 text-accent-500" />
                    </IconBox>
                    <div className="min-w-0 flex-1">
                      <div className="mb-2 flex items-center gap-3">
                        <span className="text-xs font-semibold uppercase tracking-wider text-accent-500">{c.category}</span>
                        <span className="text-xs text-muted">
                          {new Date(c.date).toLocaleDateString('fr-FR', {
                            day: 'numeric', month: 'long', year: 'numeric',
                          })}
                        </span>
                      </div>
                      <h3 className="text-lg font-semibold text-cream transition-colors group-hover:text-accent-300">{c.title}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-muted">{c.excerpt}</p>
                    </div>
                    <ArrowRight className="mt-2 h-5 w-5 shrink-0 text-muted transition-all group-hover:translate-x-1 group-hover:text-accent-400" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      {footer}
    </>
  );
}
