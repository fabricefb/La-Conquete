import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Megaphone, Send, Loader2, CheckCircle2, XCircle, Trash2,
  FileText, X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';

type Audience = 'public' | 'internal' | 'both';
type Recipient = 'secretaire' | 'pasteur';
type Status = 'en_attente' | 'publiee' | 'rejetee';

interface Submission {
  id: string;
  title: string;
  content: string;
  category: string;
  audience: Audience;
  department_id: string | null;
  submitted_by: string;
  submitted_by_name: string | null;
  recipient: Recipient;
  status: Status;
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  communication_id: string | null;
  created_at: string;
  updated_at: string;
}

interface DepartmentRow {
  id: string;
  name: string;
  leader_id?: string | null;
}

const CATEGORIES = [
  'Vie de l’église',
  'Jeûne & prière',
  'Travaux & entretien',
  'Santé & visites',
  'Départements',
  'Événement',
  'Administration',
  'Général',
];

const AUDIENCE_LABELS: Record<Audience, string> = {
  internal: 'Interne (membres)',
  public: 'Public (site)',
  both: 'Public + interne',
};

const STATUS_META: Record<Status, { label: string; cls: string }> = {
  en_attente: { label: 'En attente', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/25' },
  publiee: { label: 'Publié', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25' },
  rejetee: { label: 'Refusé', cls: 'bg-red-500/15 text-red-300 border-red-500/25' },
};

const EMPTY_FORM = {
  recipient: 'secretaire' as Recipient,
  title: '',
  category: 'Vie de l’église',
  audience: 'internal' as Audience,
  department_id: '',
  content: '',
};

function newLinkToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleDateString('fr-FR', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function isReviewerProfile(profile: ReturnType<typeof useAuth>['profile']): boolean {
  if (!profile) return false;
  return profile.is_admin === true
    || profile.is_principal_pastor === true
    || (profile.role_level ?? 0) >= 4
    || profile.pastor_category === 'secretaire'
    || profile.pastor_category === 'ancien'
    || profile.pastor_category === 'assistant_pastor';
}

interface Props {
  /** 'full' : formulaire + suivi + file de validation ; 'review' : validation seule. */
  mode?: 'full' | 'review';
}

/**
 * Demandes de communiqué : un chef de département (ou un membre) rédige un
 * projet et l'envoie au secrétariat ou au pasteur responsable. Les réviseurs
 * valident (publication automatique dans « communications ») ou refusent avec
 * un motif. L'auteur est notifié à chaque étape.
 */
export function CommunicationSubmissionsPanel({ mode = 'full' }: Props) {
  const { user, profile } = useAuth();
  const { addToast } = useToast();
  const isReviewer = isReviewerProfile(profile);

  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [myDeptIds, setMyDeptIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState('');

  const fetchAll = useCallback(async () => {
    if (!user) return;
    if (mode === 'review' && !isReviewer) { setLoading(false); return; }
    setLoading(true);

    const [subRes, deptRes, memRes] = await Promise.all([
      supabase
        .from('communication_submissions')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100),
      supabase.from('departments').select('id,name,leader_id').eq('is_active', true).order('name'),
      supabase
        .from('department_members')
        .select('department_id,is_active')
        .eq('user_id', user.id)
        .eq('is_active', true),
    ]);

    if (subRes.error) {
      const msg = subRes.error.message || '';
      const missing = subRes.error.code === '42P01'
        || subRes.error.code === 'PGRST205'
        || /communication_submissions/i.test(msg);
      setUnavailable(missing);
      if (!missing) console.warn('Demandes de communiqué :', msg);
    } else {
      setUnavailable(false);
      setSubmissions((subRes.data as Submission[]) ?? []);
    }
    if (deptRes.data) setDepartments(deptRes.data as DepartmentRow[]);
    /* Départements dont je suis chef (leader_id) ou membre actif. */
    const ledIds = ((deptRes.data ?? []) as DepartmentRow[])
      .filter((d) => d.leader_id === user.id)
      .map((d) => d.id);
    const memIds = ((memRes.data ?? []) as { department_id: string }[]).map((m) => m.department_id);
    const ids = [...new Set([...memIds, ...ledIds])];
    setMyDeptIds(ids);
    setForm((prev) => (prev.department_id || ids.length === 0 ? prev : { ...prev, department_id: ids[0] }));
    setLoading(false);
  }, [user, isReviewer, mode]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const deptName = useCallback(
    (id: string | null) => (id ? departments.find((d) => d.id === id)?.name ?? 'Département' : '—'),
    [departments],
  );

  const pending = useMemo(
    () => submissions.filter((s) => s.status === 'en_attente'),
    [submissions],
  );
  const mySubmissions = useMemo(
    () => submissions.filter((s) => s.submitted_by === user?.id),
    [submissions, user?.id],
  );
  const processed = useMemo(
    () => submissions.filter((s) => s.status !== 'en_attente').slice(0, 15),
    [submissions],
  );

  const resetForm = () => {
    setForm({ ...EMPTY_FORM, department_id: myDeptIds[0] ?? '' });
  };

  const handleSubmit = async () => {
    if (!user) return;
    if (form.title.trim().length < 3) {
      addToast('Le titre doit contenir au moins 3 caractères', 'error');
      return;
    }
    if (form.content.trim().length < 10) {
      addToast('Le contenu doit contenir au moins 10 caractères', 'error');
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.from('communication_submissions').insert({
        title: form.title.trim(),
        content: form.content.trim(),
        category: form.category,
        audience: form.audience,
        department_id: form.department_id || null,
        submitted_by: user.id,
        submitted_by_name: profile?.full_name || profile?.email || 'Membre',
        recipient: form.recipient,
        status: 'en_attente',
      });
      if (error) throw error;
      addToast(
        form.recipient === 'pasteur'
          ? 'Demande envoyée au pasteur responsable'
          : 'Demande envoyée au secrétariat',
        'success',
      );
      resetForm();
      setFormOpen(false);
      fetchAll();
    } catch (err: any) {
      addToast('Erreur lors de l’envoi : ' + (err?.message || 'Erreur inconnue'), 'error');
    }
    setSaving(false);
  };

  const handlePublish = async (s: Submission) => {
    if (!user) return;
    setProcessingId(s.id);
    try {
      const now = new Date().toISOString();
      const targetDepartment = s.audience === 'internal' && s.department_id;
      const { data: created, error: createError } = await supabase
        .from('communications')
        .insert({
          title: s.title,
          excerpt: s.content.slice(0, 180),
          content: s.content,
          category: s.category || 'Général',
          audience: s.audience,
          target_scope: targetDepartment ? 'department' : 'all',
          department_id: s.department_id,
          recipient_ids: [],
          extra_phones: [],
          show_in_marquee: false,
          marquee_text: '',
          status: 'published',
          is_active: true,
          link_token: newLinkToken(),
          published_at: now,
          created_by: user.id,
        })
        .select('id')
        .single();
      if (createError) throw createError;

      const { error: updateError } = await supabase
        .from('communication_submissions')
        .update({
          status: 'publiee',
          communication_id: created.id,
          reviewed_by: user.id,
          reviewed_at: now,
        })
        .eq('id', s.id);
      if (updateError) throw updateError;

      addToast('Communiqué validé et publié', 'success');
      fetchAll();
    } catch (err: any) {
      addToast('Erreur lors de la publication : ' + (err?.message || 'Erreur inconnue'), 'error');
    }
    setProcessingId(null);
  };

  const handleReject = async (s: Submission) => {
    if (!user) return;
    setProcessingId(s.id);
    try {
      const { error } = await supabase
        .from('communication_submissions')
        .update({
          status: 'rejetee',
          review_note: rejectNote.trim() || null,
          reviewed_by: user.id,
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', s.id);
      if (error) throw error;
      addToast('Demande refusée', 'success');
      setRejectingId(null);
      setRejectNote('');
      fetchAll();
    } catch (err: any) {
      addToast('Erreur lors du refus : ' + (err?.message || 'Erreur inconnue'), 'error');
    }
    setProcessingId(null);
  };

  const handleDelete = async (s: Submission) => {
    if (!window.confirm('Retirer cette demande de communiqué ?')) return;
    try {
      const { error } = await supabase.from('communication_submissions').delete().eq('id', s.id);
      if (error) throw error;
      addToast('Demande retirée', 'success');
      fetchAll();
    } catch (err: any) {
      addToast('Erreur : ' + (err?.message || 'Erreur inconnue'), 'error');
    }
  };

  if (!user) return null;
  if (mode === 'review' && !isReviewer) return null;

  if (unavailable) {
    return (
      <section className="glass rounded-2xl p-5 text-xs text-muted">
        Le module de demandes de communiqué sera disponible après l’application de la migration SQL.
      </section>
    );
  }

  const StatusBadge = ({ status }: { status: Status }) => (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${STATUS_META[status].cls}`}>
      {STATUS_META[status].label}
    </span>
  );

  const SubmissionCard = ({ s, showActions }: { s: Submission; showActions: boolean }) => (
    <div className="rounded-xl border border-line bg-white/[0.02] p-4 space-y-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={s.status} />
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-accent-400">
              {s.category || 'Général'}
            </span>
            <span className="text-[11px] text-muted">{AUDIENCE_LABELS[s.audience]}</span>
          </div>
          <p className="mt-1 text-sm font-semibold text-cream">{s.title}</p>
          <p className="text-[11px] text-muted">
            {s.submitted_by_name || 'Membre'}
            {' · '}{s.recipient === 'pasteur' ? 'Pasteur responsable' : 'Secrétariat'}
            {s.department_id ? ` · ${deptName(s.department_id)}` : ''}
            {' · '}{formatDate(s.created_at)}
          </p>
        </div>
        {showActions && s.status === 'en_attente' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => handlePublish(s)}
              disabled={processingId === s.id}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
            >
              {processingId === s.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              Valider et publier
            </button>
            <button
              onClick={() => { setRejectingId(rejectingId === s.id ? null : s.id); setRejectNote(''); }}
              disabled={processingId === s.id}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 px-2.5 py-1.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/10 disabled:opacity-50"
            >
              <XCircle className="h-3.5 w-3.5" /> Refuser
            </button>
          </div>
        )}
        {!isReviewer && s.status === 'en_attente' && (
          <button
            onClick={() => handleDelete(s)}
            title="Retirer ma demande"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-line text-muted transition-colors hover:border-red-500/30 hover:text-red-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <p className="whitespace-pre-line text-sm leading-relaxed text-cream/80 line-clamp-4">{s.content}</p>

      {(rejectingId === s.id || s.review_note) && (
        <div className="border-t border-line/60 pt-2.5">
          {rejectingId === s.id ? (
            <div className="space-y-2">
              <textarea
                rows={2}
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                placeholder="Motif du refus (optionnel) — transmis à l’auteur"
                className="w-full rounded-lg border border-line bg-white/5 px-3 py-2 text-xs text-cream placeholder:text-muted/60 focus:border-accent-400/50 focus:outline-none"
              />
              <div className="flex gap-2">
                <button
                  onClick={() => handleReject(s)}
                  disabled={processingId === s.id}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500 disabled:opacity-50"
                >
                  {processingId === s.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
                  Confirmer le refus
                </button>
                <button
                  onClick={() => { setRejectingId(null); setRejectNote(''); }}
                  className="rounded-lg border border-line px-3 py-1.5 text-xs text-muted hover:text-cream"
                >
                  Annuler
                </button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted">
              <span className="font-medium text-cream/80">Motif du refus : </span>{s.review_note}
            </p>
          )}
        </div>
      )}
      {s.status === 'publiee' && s.reviewed_at && (
        <p className="text-[11px] text-emerald-400/80">
          Publié le {formatDate(s.reviewed_at)}
        </p>
      )}
    </div>
  );

  /* ── Mode « validation seule » (dans l'onglet Communiqués) ── */
  if (mode === 'review') {
    return (
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-serif text-lg font-semibold text-cream">Demandes de communiqué</h3>
            <p className="text-xs text-muted">
              Projets envoyés par les départements au secrétariat ou au pasteur.
            </p>
          </div>
          {pending.length > 0 && (
            <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
              {pending.length} en attente
            </span>
          )}
        </div>
        {loading ? (
          <div className="flex items-center justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-accent-400" /></div>
        ) : pending.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line p-6 text-center text-xs text-muted">
            Aucune demande en attente.
          </div>
        ) : (
          <div className="space-y-3">
            {pending.map((s) => <SubmissionCard key={s.id} s={s} showActions />)}
          </div>
        )}
        {processed.length > 0 && (
          <details className="rounded-xl border border-line bg-white/[0.02] p-3">
            <summary className="cursor-pointer text-xs font-medium uppercase tracking-[0.16em] text-muted">
              Historique récent ({processed.length})
            </summary>
            <div className="mt-3 space-y-2">
              {processed.map((s) => <SubmissionCard key={s.id} s={s} showActions={false} />)}
            </div>
          </details>
        )}
      </section>
    );
  }

  /* ── Mode complet (Mon espace) ── */
  return (
    <section className="mb-10">
      <div className="glass rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-400/15">
              <Megaphone className="h-4 w-4 text-accent-400" />
            </span>
            <div>
              <p className="text-sm font-semibold text-cream">Proposer un communiqué</p>
              <p className="text-[11px] text-muted">
                Envoyez votre projet au secrétariat ou au pasteur responsable pour validation.
              </p>
            </div>
          </div>
          <button
            onClick={() => setFormOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-xs font-medium text-cream transition-colors hover:border-accent-400/40 hover:text-accent-300"
          >
            {formOpen ? <X className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
            {formOpen ? 'Fermer' : 'Rédiger une demande'}
          </button>
        </div>

        {formOpen && (
          <div className="space-y-4 rounded-xl border border-accent-400/20 bg-white/[0.02] p-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">Destinataire</label>
                <select
                  value={form.recipient}
                  onChange={(e) => setForm((p) => ({ ...p, recipient: e.target.value as Recipient }))}
                  className="w-full rounded-lg border border-line bg-white/5 px-3 py-2.5 text-sm text-cream focus:border-accent-400/50 focus:outline-none"
                >
                  <option value="secretaire">Secrétariat de l’église</option>
                  <option value="pasteur">Pasteur responsable</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">Catégorie</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                  className="w-full rounded-lg border border-line bg-white/5 px-3 py-2.5 text-sm text-cream focus:border-accent-400/50 focus:outline-none"
                >
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-medium text-muted">
                  Titre <span className="text-red-400">*</span>
                </label>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="Ex : Directives de la semaine"
                  className="w-full rounded-lg border border-line bg-white/5 px-3 py-2.5 text-sm text-cream placeholder:text-muted/60 focus:border-accent-400/50 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">Audience</label>
                <select
                  value={form.audience}
                  onChange={(e) => setForm((p) => ({ ...p, audience: e.target.value as Audience }))}
                  className="w-full rounded-lg border border-line bg-white/5 px-3 py-2.5 text-sm text-cream focus:border-accent-400/50 focus:outline-none"
                >
                  <option value="internal">{AUDIENCE_LABELS.internal}</option>
                  <option value="public">{AUDIENCE_LABELS.public}</option>
                  <option value="both">{AUDIENCE_LABELS.both}</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">Département concerné</label>
                <select
                  value={form.department_id}
                  onChange={(e) => setForm((p) => ({ ...p, department_id: e.target.value }))}
                  className="w-full rounded-lg border border-line bg-white/5 px-3 py-2.5 text-sm text-cream focus:border-accent-400/50 focus:outline-none"
                >
                  <option value="">Aucun / toute l’église</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}{myDeptIds.includes(d.id) ? ' (mon département)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-medium text-muted">
                  Contenu du communiqué <span className="text-red-400">*</span>
                </label>
                <textarea
                  rows={5}
                  value={form.content}
                  onChange={(e) => setForm((p) => ({ ...p, content: e.target.value }))}
                  placeholder="Rédigez le texte que le secrétariat ou le pasteur validera…"
                  className="w-full rounded-lg border border-line bg-white/5 px-3 py-2.5 text-sm text-cream placeholder:text-muted/60 focus:border-accent-400/50 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => { setFormOpen(false); resetForm(); }}
                className="rounded-lg border border-line px-3 py-2 text-xs text-muted transition-colors hover:text-cream"
              >
                Annuler
              </button>
              <button
                onClick={handleSubmit}
                disabled={saving}
                className="btn-gold inline-flex items-center gap-2 px-4 py-2 text-sm disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                Envoyer la demande
              </button>
            </div>
          </div>
        )}

        {isReviewer && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">
                À valider
              </p>
              {pending.length > 0 && (
                <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                  {pending.length}
                </span>
              )}
            </div>
            {loading ? (
              <div className="flex items-center justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-accent-400" /></div>
            ) : pending.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line p-4 text-center text-xs text-muted">
                Aucune demande en attente de validation.
              </p>
            ) : (
              <div className="space-y-2">
                {pending.map((s) => <SubmissionCard key={s.id} s={s} showActions />)}
              </div>
            )}
            {processed.length > 0 && (
              <details className="rounded-xl border border-line bg-white/[0.02] p-3">
                <summary className="cursor-pointer text-xs font-medium uppercase tracking-[0.16em] text-muted">
                  Historique récent ({processed.length})
                </summary>
                <div className="mt-3 space-y-2">
                  {processed.map((s) => <SubmissionCard key={s.id} s={s} showActions={false} />)}
                </div>
              </details>
            )}
          </div>
        )}

        {!isReviewer && (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">
              Mes demandes ({mySubmissions.length})
            </p>
            {loading ? (
              <div className="flex items-center justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-accent-400" /></div>
            ) : mySubmissions.length === 0 ? (
              <p className="text-xs leading-relaxed text-muted">
                Aucune demande pour l’instant. Cliquez sur « Rédiger une demande » pour proposer un communiqué.
              </p>
            ) : (
              <div className="space-y-2">
                {mySubmissions.map((s) => <SubmissionCard key={s.id} s={s} showActions={false} />)}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
