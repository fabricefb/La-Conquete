import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { useToast } from '../../../contexts/ToastContext';
import {
  Heart, Clock, CheckCircle2, Trash2, Loader2, Globe, Lock,
  RefreshCw, ShieldAlert, ChevronDown, Eye, EyeOff, RotateCcw,
} from 'lucide-react';
import type { PrayerRequest } from '../../../types';

/* Modération des requêtes de prière : chaque demande (formulaire public,
   onboarding, dashboard membre) arrive ici en attente. L'équipe la publie
   sur le mur (visibility = 'publique'), la marque exaucée ou la supprime.
   La colonne visibility vient de la migration 35 : tant qu'elle n'existe
   pas, un bandeau invite à l'exécuter et la publication est bloquée. */

type FilterKey = 'all' | 'pending' | 'wall' | 'answered';

const isAnsweredStatus = (s: string) => s === 'answered' || s === 'repondu';
const visibilityOf = (r: PrayerRequest) => r.visibility;

export function PrieresTab() {
  const { addToast } = useToast();
  const [rows, setRows] = useState<PrayerRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>('pending');
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const fetchRows = useCallback(async () => {
    setLoading(true);
    const [{ data, error }, probe] = await Promise.all([
      supabase.from('prayer_requests').select('*').order('created_at', { ascending: false }).limit(200),
      supabase.from('prayer_requests').select('id, visibility').limit(1),
    ]);
    setSchemaMissing(!!probe.error);
    if (error) {
      addToast('Erreur lors du chargement des requêtes de prière', 'error');
    } else {
      setRows((data ?? []) as PrayerRequest[]);
    }
    setLoading(false);
  }, [addToast]);

  useEffect(() => { void fetchRows(); }, [fetchRows]);

  const apply = async (id: string, payload: Record<string, unknown>) => {
    setBusyId(id);
    const { error } = await supabase.from('prayer_requests').update(payload).eq('id', id);
    setBusyId(null);
    if (error) {
      const missingVisibility = /visibility/i.test(error.message || '');
      addToast(
        missingVisibility
          ? 'La colonne de modération n’existe pas encore : exécutez la migration 35 dans Supabase.'
          : 'Mise à jour impossible : ' + (error.message || 'erreur inconnue'),
        'error',
      );
      if (missingVisibility) setSchemaMissing(true);
      return false;
    }
    return true;
  };

  const handlePublish = async (r: PrayerRequest) => {
    if (await apply(r.id, { visibility: 'publique' })) {
      addToast('Requête publiée sur le mur de prière', 'success');
      fetchRows();
    }
  };
  const handleUnpublish = async (r: PrayerRequest) => {
    if (await apply(r.id, { visibility: 'privee' })) {
      addToast('Requête retirée du mur', 'success');
      fetchRows();
    }
  };
  const handleAnswered = async (r: PrayerRequest) => {
    if (await apply(r.id, { status: 'answered' })) {
      addToast('Requête marquée exaucée', 'success');
      fetchRows();
    }
  };
  const handleReset = async (r: PrayerRequest) => {
    if (await apply(r.id, { status: 'received' })) {
      addToast('Requête remise en attente', 'success');
      fetchRows();
    }
  };
  const handleDelete = async (r: PrayerRequest) => {
    if (!confirm('Supprimer définitivement cette requête de prière ?')) return;
    setBusyId(r.id);
    const { error } = await supabase.from('prayer_requests').delete().eq('id', r.id);
    setBusyId(null);
    if (error) {
      addToast('Suppression impossible : ' + (error.message || 'erreur inconnue'), 'error');
      return;
    }
    addToast('Requête supprimée', 'success');
    fetchRows();
  };

  const answered = (r: PrayerRequest) => isAnsweredStatus(String(r.status));
  const onWall = (r: PrayerRequest) => visibilityOf(r) === 'publique' && !answered(r);
  const pending = (r: PrayerRequest) => !answered(r) && !onWall(r);

  const filtered = rows.filter((r) => {
    if (filter === 'pending') return pending(r);
    if (filter === 'wall') return onWall(r);
    if (filter === 'answered') return answered(r);
    return true;
  });
  const counts = {
    all: rows.length,
    pending: rows.filter(pending).length,
    wall: rows.filter(onWall).length,
    answered: rows.filter(answered).length,
  };

  const FILTERS: { key: FilterKey; label: string }[] = [
    { key: 'pending', label: `À modérer (${counts.pending})` },
    { key: 'wall', label: `Sur le mur (${counts.wall})` },
    { key: 'answered', label: `Exaucées (${counts.answered})` },
    { key: 'all', label: `Toutes (${counts.all})` },
  ];

  const statusLabel = (r: PrayerRequest) => {
    const s = String(r.status);
    if (s === 'answered' || s === 'repondu') return 'Exaucée';
    if (s === 'praying' || s === 'en_priere') return 'En prière';
    if (s === 'suivi_pastoral') return 'Suivi pastoral';
    return 'En attente';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/10">
            <Heart className="h-5 w-5 text-rose-400" />
          </div>
          <div>
            <h2 className="font-serif text-2xl font-semibold text-cream">Requêtes de prière</h2>
            <p className="text-xs text-muted">Modération avant publication sur le mur</p>
          </div>
        </div>
        <button onClick={() => fetchRows()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs font-medium text-muted transition hover:border-accent-400/40 hover:text-accent-400 disabled:opacity-50">
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Actualiser
        </button>
      </div>

      {schemaMissing && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          <div className="text-sm">
            <p className="font-medium text-amber-300">Migration 35 à exécuter</p>
            <p className="mt-1 text-xs leading-relaxed text-cream/80">
              La colonne de modération (<code className="bg-black/30 px-1">visibility</code>) n'existe pas encore
              dans la base. Exécutez <code className="bg-black/30 px-1">35_prieres_temoignages_publication.sql</code>{' '}
              (dossier <code className="bg-black/30 px-1">supabase-a-executer</code>) dans le SQL Editor de Supabase
              pour activer la publication sur le mur.
            </p>
          </div>
        </div>
      )}

      {/* Filtres */}
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`rounded-lg px-3 py-2 text-xs font-medium transition ${
              filter === f.key ? 'bg-accent-400/20 text-accent-400' : 'bg-white/5 text-muted hover:text-cream'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Liste */}
      {loading ? (
        <div className="flex justify-center py-14">
          <Loader2 className="h-6 w-6 animate-spin text-muted" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="glass rounded-2xl px-6 py-14 text-center">
          <Heart className="mx-auto h-8 w-8 text-muted" />
          <p className="mt-4 text-sm text-muted">
            {filter === 'pending'
              ? 'Aucune requête à modérer — tout est à jour.'
              : 'Aucune requête dans cette catégorie.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((r) => {
            const expanded = expandedId === r.id;
            const content = r.content || '';
            const long = content.length > 220;
            return (
              <div key={r.id} className="glass rounded-2xl p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-cream">
                        {r.is_anonymous ? 'Anonyme' : (r.author_name || 'Membre')}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        answered(r) ? 'bg-emerald-500/15 text-emerald-400' : 'bg-yellow-500/15 text-yellow-400'
                      }`}>
                        {statusLabel(r)}
                      </span>
                      {visibilityOf(r) === 'publique' && !answered(r) && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-400">
                          <Globe className="h-3 w-3" /> Sur le mur
                        </span>
                      )}
                      {r.is_confidential && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold text-red-400">
                          <Lock className="h-3 w-3" /> Confidentielle
                        </span>
                      )}
                      {visibilityOf(r) !== undefined && visibilityOf(r) !== 'publique' && !answered(r) && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-medium text-muted">
                          <EyeOff className="h-3 w-3" /> Non publiée
                        </span>
                      )}
                    </div>
                    <p className={`mt-2 text-sm leading-relaxed text-cream/90 ${expanded || !long ? '' : 'line-clamp-3'}`}>
                      {content}
                    </p>
                    {long && (
                      <button onClick={() => setExpandedId(expanded ? null : r.id)} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-accent-400 hover:text-accent-300">
                        {expanded ? 'Réduire' : 'Lire la suite'}
                        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                      </button>
                    )}
                    <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted">
                      <Clock className="h-3 w-3" />
                      {new Date(r.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {!answered(r) && visibilityOf(r) !== 'publique' && (
                      <button onClick={() => handlePublish(r)} disabled={busyId === r.id} className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/15 px-3 py-2 text-xs font-medium text-sky-400 transition hover:bg-sky-500/25 disabled:opacity-50">
                        {busyId === r.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
                        Publier sur le mur
                      </button>
                    )}
                    {!answered(r) && visibilityOf(r) === 'publique' && (
                      <button onClick={() => handleUnpublish(r)} disabled={busyId === r.id} className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-2 text-xs font-medium text-muted transition hover:text-cream disabled:opacity-50">
                        <EyeOff className="h-3.5 w-3.5" /> Retirer du mur
                      </button>
                    )}
                    {!answered(r) ? (
                      <button onClick={() => handleAnswered(r)} disabled={busyId === r.id} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-400 transition hover:bg-emerald-500/25 disabled:opacity-50">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Exaucée
                      </button>
                    ) : (
                      <button onClick={() => handleReset(r)} disabled={busyId === r.id} className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-2 text-xs font-medium text-muted transition hover:text-cream disabled:opacity-50">
                        <RotateCcw className="h-3.5 w-3.5" /> Remettre en attente
                      </button>
                    )}
                    <button
                      onClick={() => handleDelete(r)}
                      disabled={busyId === r.id}
                      aria-label="Supprimer"
                      title="Supprimer"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-500/30 text-red-400 transition hover:bg-red-500/10 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="flex items-start gap-2 text-xs leading-relaxed text-muted">
        <Eye className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Publier affiche la requête sur le mur de prière du dashboard membre et la rend visible par tous.
        Les requêtes confidentielles restent visibles ici uniquement.
      </p>
    </div>
  );
}
