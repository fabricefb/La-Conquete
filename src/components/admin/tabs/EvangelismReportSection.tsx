import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3, Download, Target, Save, Loader2, TrendingUp,
  Users, Heart, CheckCircle2, MapPin, Calendar, AlertTriangle,
  Clock, Phone, RefreshCw,
} from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import {
  EVANGELISM_PIPELINE_STAGES, EVANGELISM_PIPELINE_STAGE_LABELS,
  EVANGELISM_DECISION_LABELS,
} from '../../../types';
import type {
  EvangelismContact, EvangelismOuting, EvangelismFollowup, EvangelismStats,
  EvangelismContactSource,
} from '../../../types';

type Period = 'month' | 'quarter' | 'year' | 'all';

const PERIOD_LABELS: Record<Period, string> = {
  month: 'Ce mois',
  quarter: '3 derniers mois',
  year: 'Cette année',
  all: 'Tout l’historique',
};

const SOURCE_LABELS: Record<EvangelismContactSource, string> = {
  evangelisme: 'Évangélisation',
  culte: 'Culte',
  evenement: 'Événement',
  recommandation: 'Recommandation',
  internet: 'Internet',
  autre: 'Autre',
};

function periodStart(period: Period): Date | null {
  const now = new Date();
  if (period === 'month') return new Date(now.getFullYear(), now.getMonth(), 1);
  if (period === 'quarter') return new Date(now.getFullYear(), now.getMonth() - 2, 1);
  if (period === 'year') return new Date(now.getFullYear(), 0, 1);
  return null;
}

function inPeriod(dateStr: string | null | undefined, start: Date | null): boolean {
  if (!start) return true;
  if (!dateStr) return false;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return false;
  return d.getTime() >= start.getTime();
}

function monthKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

function pct(n: number, total: number): number {
  if (!total) return 0;
  return Math.round((n / total) * 100);
}

function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]): void {
  const csv = rows.map((row) => row.map((v) => {
    const s = v == null ? '' : String(v);
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(';')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function frDate(v: string | null | undefined): string {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString('fr-FR');
}

interface Goals {
  id?: string;
  month: string;
  contacts_goal: number;
  decisions_goal: number;
  followups_goal: number;
  outings_goal: number;
}

const EMPTY_GOALS: Goals = {
  month: monthKey(),
  contacts_goal: 0,
  decisions_goal: 0,
  followups_goal: 0,
  outings_goal: 0,
};

interface Props {
  contacts: EvangelismContact[];
  outings: EvangelismOuting[];
  followups: EvangelismFollowup[];
  stats: EvangelismStats;
}

/**
 * Rapport analytique du département Évangélisation :
 * — indicateurs et taux de conversion sur une période,
 * — entonnoir du pipeline des âmes,
 * — évolution sur 6 mois, répartition par quartier et par source,
 * — objectifs mensuels (table evangelism_goals),
 * — exports CSV (contacts, suivis, synthèse).
 */
export function EvangelismReportSection({ contacts, outings, followups, stats }: Props) {
  const { user } = useAuth();
  const { addToast } = useToast();

  const [period, setPeriod] = useState<Period>('quarter');
  const start = useMemo(() => periodStart(period), [period]);

  const filteredContacts = useMemo(
    () => contacts.filter((c) => inPeriod(c.created_at, start)),
    [contacts, start],
  );
  const filteredOutings = useMemo(
    () => outings.filter((o) => inPeriod(o.outing_date, start)),
    [outings, start],
  );
  const filteredFollowups = useMemo(
    () => followups.filter((f) => inPeriod(f.scheduled_date, start)),
    [followups, start],
  );

  const metrics = useMemo(() => {
    const total = filteredContacts.length;
    const decisions = filteredContacts.filter((c) => c.decision === 'accepte_christ').length;
    const integrated = filteredContacts.filter(
      (c) => c.status === 'integre_eglise' || c.pipeline_stage === 'integre_eglise' || c.pipeline_stage === 'baptise',
    ).length;
    const baptized = filteredContacts.filter((c) => c.baptized === true).length;
    const cameToCulte = filteredContacts.filter((c) => c.came_to_culte === true).length;
    const newVisitors = filteredContacts.filter((c) => c.is_new_visitor === true).length;
    const followupsTotal = filteredFollowups.length;
    const followupsDone = filteredFollowups.filter((f) => f.completed_at !== null).length;
    const today = new Date().toISOString().slice(0, 10);
    const overdue = filteredFollowups.filter(
      (f) => !f.completed_at && f.scheduled_date < today,
    ).length;
    const rdvDone = filteredContacts.filter((c) => c.rdv_status === 'realise').length;
    return {
      total, decisions, integrated, baptized, cameToCulte, newVisitors,
      followupsTotal, followupsDone, overdue, rdvDone,
      conversion: pct(decisions, total),
      integration: pct(integrated, total),
      followupRate: pct(followupsDone, followupsTotal),
    };
  }, [filteredContacts, filteredFollowups]);

  /* ── Entonnoir pipeline ── */
  const funnel = useMemo(() => {
    const stages = EVANGELISM_PIPELINE_STAGES.filter((s) => s.key !== 'perdu_de_vue');
    const counts = stages.map((s) => ({
      ...s,
      count: filteredContacts.filter((c) => (c.pipeline_stage || 'nouveau_contact') === s.key).length,
    }));
    const max = Math.max(1, ...counts.map((c) => c.count));
    return { counts, max };
  }, [filteredContacts]);

  /* ── Évolution 6 mois ── */
  const monthly = useMemo(() => {
    const now = new Date();
    const rows = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      return {
        key,
        label: d.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', ''),
        contacts: 0,
        decisions: 0,
      };
    });
    const byKey = new Map(rows.map((r) => [r.key, r]));
    for (const c of contacts) {
      if (!c.created_at) continue;
      const key = c.created_at.slice(0, 7);
      const row = byKey.get(key);
      if (!row) continue;
      row.contacts += 1;
      if (c.decision === 'accepte_christ') row.decisions += 1;
    }
    const max = Math.max(1, ...rows.map((r) => Math.max(r.contacts, r.decisions)));
    return { rows, max };
  }, [contacts]);

  /* ── Répartition par quartier ── */
  const byQuartier = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of filteredContacts) {
      const key = c.quartier?.trim() || 'Non renseigné';
      map.set(key, (map.get(key) || 0) + 1);
    }
    const rows = Array.from(map.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
    const max = Math.max(1, ...rows.map((r) => r.count));
    return { rows, max };
  }, [filteredContacts]);

  /* ── Répartition par source ── */
  const bySource = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of filteredContacts) {
      const key = SOURCE_LABELS[(c.source || 'autre') as EvangelismContactSource] || 'Autre';
      map.set(key, (map.get(key) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);
  }, [filteredContacts]);

  /* ── Objectifs mensuels ── */
  const [goals, setGoals] = useState<Goals>({ ...EMPTY_GOALS });
  const [goalsAvailable, setGoalsAvailable] = useState(true);
  const [goalsLoading, setGoalsLoading] = useState(true);
  const [goalsSaving, setGoalsSaving] = useState(false);

  const fetchGoals = useCallback(async () => {
    setGoalsLoading(true);
    const m = monthKey();
    const { data, error } = await supabase
      .from('evangelism_goals')
      .select('id,month,contacts_goal,decisions_goal,followups_goal,outings_goal')
      .eq('month', m)
      .maybeSingle();
    if (error) {
      const missing = error.code === '42P01' || error.code === 'PGRST205'
        || /evangelism_goals/i.test(error.message || '');
      setGoalsAvailable(missing ? false : true);
      if (!missing) console.warn('Objectifs évangélisation :', error.message);
      setGoals({ ...EMPTY_GOALS, month: m });
    } else if (data) {
      setGoals({ ...(data as Goals), month: m });
    } else {
      setGoals({ ...EMPTY_GOALS, month: m });
    }
    setGoalsLoading(false);
  }, []);

  useEffect(() => { fetchGoals(); }, [fetchGoals]);

  const currentMonthActual = useMemo(() => {
    const now = new Date();
    const mStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const mEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
    const inMonth = (v: string | null | undefined) => {
      if (!v) return false;
      const t = new Date(v).getTime();
      return t >= mStart && t < mEnd;
    };
    return {
      contacts: contacts.filter((c) => inMonth(c.created_at)).length,
      decisions: contacts.filter((c) => inMonth(c.created_at) && c.decision === 'accepte_christ').length,
      followups: followups.filter((f) => inMonth(f.scheduled_date)).length,
      outings: outings.filter((o) => inMonth(o.outing_date)).length,
    };
  }, [contacts, followups, outings]);

  const saveGoals = async () => {
    if (!user) return;
    setGoalsSaving(true);
    try {
      const payload = {
        month: goals.month,
        contacts_goal: Math.max(0, Number(goals.contacts_goal) || 0),
        decisions_goal: Math.max(0, Number(goals.decisions_goal) || 0),
        followups_goal: Math.max(0, Number(goals.followups_goal) || 0),
        outings_goal: Math.max(0, Number(goals.outings_goal) || 0),
        updated_by: user.id,
      };
      const { error } = await supabase
        .from('evangelism_goals')
        .upsert(payload, { onConflict: 'month' });
      if (error) throw error;
      addToast('Objectifs du mois enregistrés', 'success');
      fetchGoals();
    } catch (err: any) {
      addToast('Erreur lors de l’enregistrement : ' + (err?.message || 'Erreur inconnue'), 'error');
    }
    setGoalsSaving(false);
  };

  /* ── Exports CSV ── */
  const exportContacts = () => {
    const rows: (string | number | null)[][] = [[
      'Nom', 'Téléphone', 'WhatsApp', 'Quartier', 'Décision', 'Statut',
      'Étape pipeline', 'Source', 'Assigné à', 'Nouveau venu', 'Participé culte',
      'Baptisé', 'Date baptême', 'Créé le',
    ]];
    for (const c of filteredContacts) {
      rows.push([
        c.full_name, c.phone, c.whatsapp, c.quartier,
        EVANGELISM_DECISION_LABELS[c.decision] || c.decision,
        c.status,
        EVANGELISM_PIPELINE_STAGE_LABELS[c.pipeline_stage || 'nouveau_contact'] || c.pipeline_stage,
        SOURCE_LABELS[(c.source || 'autre') as EvangelismContactSource] || c.source,
        c.assigned_to_name, c.is_new_visitor ? 'Oui' : 'Non',
        c.came_to_culte ? 'Oui' : 'Non', c.baptized ? 'Oui' : 'Non',
        frDate(c.baptism_date), frDate(c.created_at),
      ]);
    }
    downloadCsv(`evangelisation-contacts-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    addToast(`${filteredContacts.length} contact(s) exporté(s)`, 'success');
  };

  const exportFollowups = () => {
    const byId = new Map(contacts.map((c) => [c.id, c]));
    const rows: (string | number | null)[][] = [[
      'Contact', 'Téléphone', 'Type de suivi', 'Date prévue', 'Résultat',
      'Complété', 'Date de réalisation', 'Notes',
    ]];
    for (const f of filteredFollowups) {
      const c = byId.get(f.contact_id);
      rows.push([
        c?.full_name || 'Contact supprimé', c?.phone || '', f.followup_type,
        frDate(f.scheduled_date), f.result, f.completed_at ? 'Oui' : 'Non',
        f.completed_at ? frDate(f.completed_at) : '', f.notes,
      ]);
    }
    downloadCsv(`evangelisation-suivis-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    addToast(`${filteredFollowups.length} suivi(s) exporté(s)`, 'success');
  };

  const exportReport = () => {
    const rows: (string | number | null)[][] = [
      ['Rapport Évangélisation — La Conquête'],
      ['Période', PERIOD_LABELS[period]],
      ['Généré le', new Date().toLocaleString('fr-FR')],
      [],
      ['Indicateur', 'Valeur'],
      ['Contacts', metrics.total],
      ['Décisions pour Christ', metrics.decisions],
      ['Taux de conversion (%)', metrics.conversion],
      ['Intégrés à l’église', metrics.integrated],
      ['Baptisés', metrics.baptized],
      ['Venus au culte', metrics.cameToCulte],
      ['Nouveaux venus', metrics.newVisitors],
      ['Suivis planifiés', metrics.followupsTotal],
      ['Suivis réalisés', metrics.followupsDone],
      ['Relances en retard', metrics.overdue],
      ['Sorties', filteredOutings.length],
      [],
      ['Pipeline', 'Contacts'],
      ...funnel.counts.map((s) => [s.label, s.count]),
      [],
      ['Quartier', 'Contacts'],
      ...byQuartier.rows.map((q) => [q.label, q.count]),
    ];
    downloadCsv(`evangelisation-rapport-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    addToast('Synthèse exportée', 'success');
  };

  const kpis = [
    { label: 'Contacts', value: metrics.total, icon: Users, color: 'text-blue-400', hint: `${stats.total_contacts} au total` },
    { label: 'Décisions pour Christ', value: metrics.decisions, icon: Heart, color: 'text-pink-400', hint: `${metrics.conversion}% des contacts` },
    { label: 'Intégrés à l’église', value: metrics.integrated, icon: CheckCircle2, color: 'text-green-400', hint: `${metrics.integration}% des contacts` },
    { label: 'Baptisés', value: metrics.baptized, icon: TrendingUp, color: 'text-yellow-400', hint: `${metrics.cameToCulte} venus au culte` },
    { label: 'Suivis réalisés', value: metrics.followupsDone, icon: Phone, color: 'text-emerald-400', hint: `${metrics.followupRate}% des suivis` },
    { label: 'Relances en retard', value: metrics.overdue, icon: AlertTriangle, color: 'text-amber-400', hint: 'suivis non complétés' },
    { label: 'RDV réalisés', value: metrics.rdvDone, icon: Calendar, color: 'text-purple-400', hint: 'rendez-vous aboutis' },
    { label: 'Sorties', value: filteredOutings.length, icon: MapPin, color: 'text-accent-400', hint: `${metrics.newVisitors} nouveaux venus` },
  ];

  const progress = (actual: number, goal: number) => {
    if (!goal || goal <= 0) return 0;
    return Math.min(100, Math.round((actual / goal) * 100));
  };

  const goalRows = [
    { key: 'contacts_goal' as const, label: 'Nouveaux contacts', actual: currentMonthActual.contacts, color: 'bg-blue-500' },
    { key: 'decisions_goal' as const, label: 'Décisions pour Christ', actual: currentMonthActual.decisions, color: 'bg-pink-500' },
    { key: 'followups_goal' as const, label: 'Suivis planifiés', actual: currentMonthActual.followups, color: 'bg-emerald-500' },
    { key: 'outings_goal' as const, label: 'Sorties d’évangélisation', actual: currentMonthActual.outings, color: 'bg-amber-500' },
  ];

  return (
    <div className="space-y-4">
      {/* Période + exports */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-xl bg-white/5 p-1">
          {(Object.keys(PERIOD_LABELS) as Period[]).map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                period === p ? 'bg-accent-500 text-white' : 'text-muted hover:text-cream'
              }`}
            >
              {PERIOD_LABELS[p]}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={exportContacts}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-cream transition-colors hover:bg-white/10"
          >
            <Download className="h-3.5 w-3.5" /> Contacts CSV
          </button>
          <button
            onClick={exportFollowups}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-cream transition-colors hover:bg-white/10"
          >
            <Download className="h-3.5 w-3.5" /> Suivis CSV
          </button>
          <button
            onClick={exportReport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-cream transition-colors hover:bg-white/10"
          >
            <BarChart3 className="h-3.5 w-3.5" /> Synthèse CSV
          </button>
        </div>
      </div>

      {/* KPI */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className="glass-card rounded-xl p-4">
            <div className="flex items-center justify-between">
              <k.icon className={`h-4 w-4 ${k.color}`} />
            </div>
            <p className="mt-2 text-2xl font-bold text-cream">{k.value}</p>
            <p className="text-xs font-medium text-cream/80">{k.label}</p>
            <p className="mt-0.5 text-[10px] text-muted">{k.hint}</p>
          </div>
        ))}
      </div>

      {/* Entonnoir + évolution */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="glass-card rounded-xl p-5">
          <div className="mb-4 flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-accent-400" />
            <h3 className="text-sm font-semibold text-cream">Entonnoir du pipeline des âmes</h3>
          </div>
          {filteredContacts.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted">Aucun contact sur cette période.</p>
          ) : (
            <div className="space-y-2.5">
              {funnel.counts.map((stage) => (
                <div key={stage.key}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="text-cream/85">{stage.label}</span>
                    <span className="text-muted">
                      {stage.count} · {pct(stage.count, filteredContacts.length)}%
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/5">
                    <div
                      className={`h-full rounded-full ${stage.bg}`}
                      style={{ width: `${stage.count === 0 ? 0 : Math.max(4, Math.round((stage.count / funnel.max) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-card rounded-xl p-5">
          <div className="mb-4 flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-accent-400" />
            <h3 className="text-sm font-semibold text-cream">Évolution sur 6 mois</h3>
          </div>
          <div className="flex h-52 items-end justify-between gap-2">
            {monthly.rows.map((m) => (
              <div key={m.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                <div className="flex h-40 w-full items-end justify-center gap-1">
                  <div
                    title={`${m.contacts} contact(s)`}
                    className="w-1/3 rounded-t bg-blue-500/80"
                    style={{ height: `${m.contacts === 0 ? 0 : Math.max(4, Math.round((m.contacts / monthly.max) * 100))}%` }}
                  />
                  <div
                    title={`${m.decisions} décision(s)`}
                    className="w-1/3 rounded-t bg-pink-500/80"
                    style={{ height: `${m.decisions === 0 ? 0 : Math.max(4, Math.round((m.decisions / monthly.max) * 100))}%` }}
                  />
                </div>
                <span className="text-[10px] capitalize text-muted">{m.label}</span>
              </div>
            ))}
          </div>
          <div className="mt-2 flex items-center justify-center gap-4 text-[10px] text-muted">
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-blue-500/80" /> Contacts</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-pink-500/80" /> Décisions</span>
          </div>
        </div>
      </div>

      {/* Quartiers + sources */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="glass-card rounded-xl p-5">
          <div className="mb-4 flex items-center gap-2">
            <MapPin className="h-4 w-4 text-accent-400" />
            <h3 className="text-sm font-semibold text-cream">Contacts par quartier</h3>
          </div>
          {byQuartier.rows.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted">Aucun quartier renseigné.</p>
          ) : (
            <div className="space-y-2.5">
              {byQuartier.rows.map((q) => (
                <div key={q.label}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="truncate text-cream/85">{q.label}</span>
                    <span className="text-muted">{q.count}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/5">
                    <div
                      className="h-full rounded-full bg-accent-400/80"
                      style={{ width: `${Math.max(4, Math.round((q.count / byQuartier.max) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-card rounded-xl p-5">
          <div className="mb-4 flex items-center gap-2">
            <Users className="h-4 w-4 text-accent-400" />
            <h3 className="text-sm font-semibold text-cream">Origine des contacts</h3>
          </div>
          {bySource.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted">Aucune donnée sur cette période.</p>
          ) : (
            <div className="space-y-2">
              {bySource.map((s) => (
                <div key={s.label} className="flex items-center gap-3">
                  <span className="w-32 truncate text-xs text-cream/85">{s.label}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/5">
                    <div
                      className="h-full rounded-full bg-emerald-500/70"
                      style={{ width: `${Math.max(4, pct(s.count, filteredContacts.length))}%` }}
                    />
                  </div>
                  <span className="w-12 text-right text-xs text-muted">
                    {s.count} · {pct(s.count, filteredContacts.length)}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Objectifs mensuels */}
      <div className="glass-card rounded-xl p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-accent-400" />
            <h3 className="text-sm font-semibold text-cream">Objectifs du mois en cours</h3>
          </div>
          {goalsAvailable && (
            <button
              onClick={saveGoals}
              disabled={goalsSaving || goalsLoading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent-500 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-600 disabled:opacity-50"
            >
              {goalsSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Enregistrer les objectifs
            </button>
          )}
        </div>

        {!goalsAvailable ? (
          <p className="rounded-lg border border-dashed border-white/10 p-4 text-xs text-muted">
            Les objectifs mensuels seront disponibles après l’application de la migration SQL
            <span className="mx-1 font-mono">evangelism_goals</span>.
          </p>
        ) : goalsLoading ? (
          <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-accent-400" /></div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {goalRows.map((g) => {
              const goal = Number(goals[g.key]) || 0;
              const rate = progress(g.actual, goal);
              return (
                <div key={g.key} className="rounded-lg border border-white/5 bg-white/[0.02] p-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-cream">{g.label}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted">réalisé : {g.actual}</span>
                      <input
                        type="number"
                        min={0}
                        value={goal}
                        onChange={(e) => setGoals((p) => ({ ...p, [g.key]: Math.max(0, Number(e.target.value) || 0) }))}
                        className="w-20 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-right text-xs text-cream focus:border-accent-500/50 focus:outline-none"
                        title="Objectif mensuel"
                      />
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/5">
                      <div className={`h-full rounded-full ${g.color}`} style={{ width: `${rate}%` }} />
                    </div>
                    <span className="w-10 text-right text-[10px] text-muted">
                      {goal > 0 ? `${rate}%` : '—'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <p className="mt-3 flex items-center gap-1.5 text-[10px] text-muted">
          <Clock className="h-3 w-3" />
          Les objectifs sont enregistrés par mois et partagés avec l’équipe d’évangélisation.
          <button
            onClick={fetchGoals}
            className="ml-1 inline-flex items-center gap-1 text-accent-400 hover:text-accent-300"
            title="Actualiser"
          >
            <RefreshCw className="h-3 w-3" />
          </button>
        </p>
      </div>
    </div>
  );
}
