import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { Megaphone, ChevronDown, CheckCircle, Users } from '../../lib/icons';

interface SecretariatCommunication {
  id: string;
  title: string;
  excerpt: string;
  content: string;
  category: string;
  audience: 'public' | 'internal' | 'both';
  department_id: string | null;
  target_scope: 'all' | 'department' | 'selection';
  recipient_ids: string[];
  published_at: string;
  expires_at: string | null;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long',
  });
}

function isVisibleTo(
  item: SecretariatCommunication,
  userId: string,
  departmentIds: Set<string>,
): boolean {
  if (item.expires_at && new Date(item.expires_at).getTime() < Date.now()) return false;
  if (item.target_scope === 'all') return true;
  if (item.target_scope === 'selection') return item.recipient_ids.includes(userId);
  return item.department_id !== null && departmentIds.has(item.department_id);
}

/**
 * Directives du secrétariat sur le tableau de bord membre.
 * Le membre voit les communiqués publiés qui le concernent et son
 * ouverture vaut accusé de lecture (table communication_receipts).
 */
export function SecretariatCommunications() {
  const { user } = useAuth();
  const [items, setItems] = useState<SecretariatCommunication[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    (async () => {
      const [commRes, deptRes, receiptsRes] = await Promise.all([
        supabase
          .from('communications')
          .select('id,title,excerpt,content,category,audience,department_id,target_scope,recipient_ids,published_at,expires_at')
          .eq('status', 'published')
          .eq('is_active', true)
          .in('audience', ['internal', 'both'])
          .order('published_at', { ascending: false })
          .limit(20),
        supabase
          .from('department_members')
          .select('department_id,is_active')
          .eq('user_id', user.id),
        supabase
          .from('communication_receipts')
          .select('communication_id')
          .eq('user_id', user.id),
      ]);

      if (cancelled) return;

      // Colonnes absentes tant que le script SQL 34 n'est pas exécuté.
      if (commRes.error) {
        setLoaded(true);
        return;
      }

      const departmentIds = new Set(
        ((deptRes.data ?? []) as { department_id: string; is_active: boolean }[])
          .filter((d) => d.is_active)
          .map((d) => d.department_id),
      );
      const visible = ((commRes.data ?? []) as SecretariatCommunication[])
        .filter((item) => isVisibleTo(item, user.id, departmentIds));

      setItems(visible);
      setReadIds(new Set(
        ((receiptsRes.data ?? []) as { communication_id: string }[])
          .map((r) => r.communication_id),
      ));
      setLoaded(true);
    })();

    return () => { cancelled = true; };
  }, [user]);

  const unread = useMemo(
    () => items.filter((item) => !readIds.has(item.id)).length,
    [items, readIds],
  );

  if (!loaded || items.length === 0) return null;

  function toggle(item: SecretariatCommunication) {
    setExpanded((prev) => (prev === item.id ? null : item.id));
    if (!user || readIds.has(item.id)) return;
    setReadIds((prev) => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });
    void supabase
      .from('communication_receipts')
      .upsert(
        { communication_id: item.id, user_id: user.id },
        { onConflict: 'communication_id,user_id' },
      )
      .then(({ error }) => {
        if (error) console.warn('Accusé de lecture non enregistré :', error.message);
      });
  }

  return (
    <section className="mb-10">
      <div className="glass rounded-2xl p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-400/15">
              <Megaphone className="h-4 w-4 text-accent-400" />
            </span>
            <div>
              <p className="text-sm font-semibold text-cream">Communiqués du secrétariat</p>
              <p className="text-[11px] text-muted">Directives de la semaine et informations internes</p>
            </div>
          </div>
          {unread > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent-400/15 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-accent-400">
              {unread} non lu{unread > 1 ? 's' : ''}
            </span>
          )}
        </div>

        <div className="space-y-2">
          {items.map((item) => {
            const isOpen = expanded === item.id;
            const isRead = readIds.has(item.id);
            return (
              <div key={item.id} className="overflow-hidden rounded-xl border border-line bg-white/[0.02]">
                <button
                  onClick={() => toggle(item)}
                  className="flex w-full items-center gap-3 p-3.5 text-left transition-colors hover:bg-white/[0.03]"
                  aria-expanded={isOpen}
                >
                  <span className={`h-2 w-2 shrink-0 rounded-full ${isRead ? 'bg-transparent' : 'bg-accent-400'}`} />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-accent-400">
                        {item.category || 'Général'}
                      </span>
                      <span className="text-[11px] text-muted">{formatDate(item.published_at)}</span>
                      {item.target_scope === 'department' && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                          <Users className="h-3 w-3" /> département
                        </span>
                      )}
                    </span>
                    <span className="truncate text-sm font-medium text-cream">{item.title}</span>
                    {!isOpen && item.excerpt && (
                      <span className="truncate text-xs text-muted">{item.excerpt}</span>
                    )}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-muted transition-transform ${isOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                {isOpen && (
                  <div className="border-t border-line/60 px-4 pb-4 pt-3">
                    <p className="whitespace-pre-line text-sm leading-relaxed text-cream/85">
                      {item.content}
                    </p>
                    <p className="mt-3 flex items-center gap-1.5 text-[11px] text-emerald-400">
                      <CheckCircle className="h-3.5 w-3.5" /> Lu — accusé enregistré
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
