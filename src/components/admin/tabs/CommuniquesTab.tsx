import { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../../lib/supabase';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { CommunicationSubmissionsPanel } from '../CommunicationSubmissionsPanel';
import { getCategoryPermissions } from '../../../lib/permissions';
import {
  Plus, Trash2, Save, X, Edit3, Loader2, Eye, EyeOff, Copy, Link2,
  Users, Building2, Megaphone, Send, Search, Check,
} from 'lucide-react';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Audience = 'public' | 'internal' | 'both';
type TargetScope = 'all' | 'department' | 'selection';
type Status = 'draft' | 'published' | 'archived';

interface Communication {
  id: string;
  title: string;
  excerpt: string;
  content: string;
  category: string;
  is_active: boolean;
  status: Status;
  audience: Audience;
  department_id: string | null;
  target_scope: TargetScope;
  recipient_ids: string[];
  extra_phones: string[];
  show_in_marquee: boolean;
  marquee_text: string;
  link_token: string | null;
  expires_at: string | null;
  published_at: string;
  created_at: string;
  updated_at: string;
}

interface Member {
  id: string;
  full_name: string | null;
  email: string;
  phone: string | null;
  role_level: number;
  pastor_category: string | null;
}

interface DepartmentRow {
  id: string;
  name: string;
}

interface DepartmentMemberRow {
  user_id: string;
  department_id: string;
  is_active: boolean;
}

interface FormState {
  title: string;
  excerpt: string;
  content: string;
  category: string;
  audience: Audience;
  targetScope: TargetScope;
  departmentId: string;
  recipientIds: string[];
  extraPhones: string;
  showInMarquee: boolean;
  marqueeText: string;
  status: Status;
  expiresAt: string;
}

const EMPTY_FORM: FormState = {
  title: '',
  excerpt: '',
  content: '',
  category: 'Vie de l’église',
  audience: 'internal',
  targetScope: 'all',
  departmentId: '',
  recipientIds: [],
  extraPhones: '',
  showInMarquee: false,
  marqueeText: '',
  status: 'published',
  expiresAt: '',
};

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

const AUDIENCE_LABEL: Record<Audience, string> = {
  public: 'Public',
  internal: 'Interne',
  both: 'Public + interne',
};

const TARGET_LABEL: Record<TargetScope, string> = {
  all: 'Tous les membres',
  department: 'Un département',
  selection: 'Membres choisis',
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleDateString('fr-FR', {
    day: 'numeric', month: 'long', year: 'numeric',
  });
}

function toDateInput(dateStr: string | null): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function newLinkToken(): string {
  // 192 bits : un lien de communiqué partagé ne doit pas être devinable.
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function whatsappNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `243${digits.slice(1)}`;
  return digits;
}

function shareLink(token: string | null): string {
  if (!token) return '';
  return `${window.location.origin}${window.location.pathname}#communiques/${token}`;
}

function whatsappMessage(item: Communication, link: string): string {
  const body = item.excerpt?.trim() || item.content.trim();
  return `*${item.title}*\n\n${body}${link ? `\n\n${link}` : ''}`;
}

function SkeletonCard() {
  return (
    <div className="glass rounded-2xl p-6 animate-pulse">
      <div className="space-y-3">
        <div className="h-4 w-1/3 rounded bg-white/5" />
        <div className="h-3 w-1/4 rounded bg-white/5" />
        <div className="h-3 w-1/2 rounded bg-white/5" />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function CommuniquesTab() {
  const { addToast } = useToast();
  const { profile, isFullAdmin } = useAuth();
  const categoryPerms = getCategoryPermissions(profile);
  const canPublish = isFullAdmin
    || profile?.is_principal_pastor === true
    || profile?.pastor_category === 'secretaire'
    || categoryPerms.publishLogistic
    || categoryPerms.publishSpiritual
    || (profile?.role_level ?? 0) >= 3;

  const [items, setItems] = useState<Communication[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [deptMembers, setDeptMembers] = useState<DepartmentMemberRow[]>([]);
  const [readCounts, setReadCounts] = useState<Record<string, number>>({});
  const [membersUnavailable, setMembersUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [memberSearch, setMemberSearch] = useState('');
  const [openDistribution, setOpenDistribution] = useState<string | null>(null);

  // ---- fetch ---------------------------------------------------------------

  const fetchItems = useCallback(async () => {
    setLoading(true);
    const [commRes, deptRes, membersRes, deptMembersRes, receiptsRes] = await Promise.all([
      supabase.from('communications').select('*').order('published_at', { ascending: false }),
      supabase.from('departments').select('id,name').order('name'),
      supabase.from('user_profiles').select('id,full_name,email,phone,role_level,pastor_category').order('full_name'),
      supabase.from('department_members').select('user_id,department_id,is_active'),
      supabase.from('communication_receipts').select('communication_id'),
    ]);

    if (commRes.error) {
      addToast('Erreur lors du chargement des communiqués', 'error');
    } else {
      setItems((commRes.data as Communication[]) ?? []);
    }
    if (deptRes.data) setDepartments(deptRes.data as DepartmentRow[]);
    if (deptMembersRes.data) setDeptMembers(deptMembersRes.data as DepartmentMemberRow[]);

    if (membersRes.error) {
      setMembersUnavailable(true);
    } else {
      setMembersUnavailable(false);
      setMembers((membersRes.data as Member[]) ?? []);
    }

    if (receiptsRes.data) {
      const counts: Record<string, number> = {};
      for (const row of receiptsRes.data as { communication_id: string }[]) {
        counts[row.communication_id] = (counts[row.communication_id] ?? 0) + 1;
      }
      setReadCounts(counts);
    }
    setLoading(false);
  }, [addToast]);

  useEffect(() => { fetchItems(); }, [fetchItems]);

  // ---- members helpers -----------------------------------------------------

  const membersById = useMemo(() => {
    const map = new Map<string, Member>();
    for (const m of members) map.set(m.id, m);
    return map;
  }, [members]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) =>
      (m.full_name ?? '').toLowerCase().includes(q)
      || m.email.toLowerCase().includes(q)
      || (m.phone ?? '').includes(q),
    );
  }, [members, memberSearch]);

  function recipientsFor(item: Communication): { name: string; phone: string }[] {
    const phones: { name: string; phone: string }[] = [];
    let ids: string[] = [];
    if (item.target_scope === 'all') {
      ids = members.map((m) => m.id);
    } else if (item.target_scope === 'selection') {
      ids = item.recipient_ids ?? [];
    } else if (item.target_scope === 'department' && item.department_id) {
      ids = deptMembers
        .filter((d) => d.department_id === item.department_id && d.is_active)
        .map((d) => d.user_id);
    }
    for (const id of ids) {
      const member = membersById.get(id);
      if (member?.phone) phones.push({ name: member.full_name ?? member.email, phone: member.phone });
    }
    for (const phone of item.extra_phones ?? []) {
      if (phone.trim()) phones.push({ name: phone, phone });
    }
    return phones;
  }

  // ---- form ---------------------------------------------------------------

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setMemberSearch('');
    setFormOpen(true);
  };

  const openEdit = (item: Communication) => {
    setEditingId(item.id);
    setForm({
      title: item.title,
      excerpt: item.excerpt ?? '',
      content: item.content ?? '',
      category: item.category || 'Général',
      audience: item.audience ?? 'public',
      targetScope: item.target_scope ?? 'all',
      departmentId: item.department_id ?? '',
      recipientIds: item.recipient_ids ?? [],
      extraPhones: (item.extra_phones ?? []).join('\n'),
      showInMarquee: item.show_in_marquee ?? false,
      marqueeText: item.marquee_text ?? '',
      status: item.status ?? 'published',
      expiresAt: toDateInput(item.expires_at),
    });
    setMemberSearch('');
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  function setField<K extends keyof FormState>(field: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function toggleRecipient(id: string) {
    setForm((prev) => ({
      ...prev,
      recipientIds: prev.recipientIds.includes(id)
        ? prev.recipientIds.filter((r) => r !== id)
        : [...prev.recipientIds, id],
    }));
  }

  const extraPhones = useMemo(
    () => form.extraPhones.split(/[\n,;]+/).map((p) => p.trim()).filter(Boolean),
    [form.extraPhones],
  );

  // ---- save ---------------------------------------------------------------

  const handleSave = async () => {
    if (!form.title.trim() || !form.content.trim()) {
      addToast('Le titre et le contenu sont obligatoires', 'error');
      return;
    }
    if (form.targetScope === 'department' && !form.departmentId) {
      addToast('Choisissez le département concerné', 'error');
      return;
    }
    if (form.targetScope === 'selection' && form.recipientIds.length === 0 && extraPhones.length === 0) {
      addToast('Sélectionnez au moins un membre ou saisissez un numéro', 'error');
      return;
    }
    if (form.showInMarquee && form.audience === 'internal') {
      addToast('La bande passante est publique : choisissez Public ou Public + interne', 'error');
      return;
    }

    setSaving(true);
    const existing = editingId ? items.find((i) => i.id === editingId) : null;
    const payload = {
      title: form.title.trim(),
      excerpt: form.excerpt.trim(),
      content: form.content.trim(),
      category: form.category.trim() || 'Général',
      audience: form.audience,
      target_scope: form.targetScope,
      department_id: form.targetScope === 'department' ? form.departmentId : null,
      recipient_ids: form.targetScope === 'selection' ? form.recipientIds : [],
      extra_phones: extraPhones,
      show_in_marquee: form.audience !== 'internal' && form.showInMarquee,
      marquee_text: form.marqueeText.trim(),
      status: form.status,
      is_active: form.status === 'published',
      link_token: existing?.link_token ?? newLinkToken(),
      expires_at: form.expiresAt ? new Date(`${form.expiresAt}T23:59:59`).toISOString() : null,
      published_at: existing?.published_at ?? new Date().toISOString(),
    };

    try {
      if (editingId) {
        const { error } = await supabase.from('communications').update(payload).eq('id', editingId);
        if (error) throw error;
        addToast(form.status === 'published' ? 'Communiqué publié' : 'Communiqué enregistré', 'success');
      } else {
        const { error } = await supabase.from('communications').insert({
          ...payload,
          created_by: profile?.id ?? null,
        });
        if (error) throw error;
        addToast(form.status === 'published' ? 'Communiqué publié' : 'Brouillon enregistré', 'success');
      }
      closeForm();
      fetchItems();
    } catch (err: any) {
      addToast('Erreur lors de la sauvegarde : ' + (err?.message || 'Erreur inconnue'), 'error');
    }
    setSaving(false);
  };

  // ---- actions ------------------------------------------------------------

  const toggleStatus = async (item: Communication) => {
    const next: Status = item.status === 'published' ? 'draft' : 'published';
    const { error } = await supabase
      .from('communications')
      .update({ status: next, is_active: next === 'published' })
      .eq('id', item.id);
    if (error) { addToast('Erreur : ' + error.message, 'error'); return; }
    addToast(next === 'published' ? 'Communiqué publié' : 'Communiqué repassé en brouillon', 'success');
    fetchItems();
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Supprimer définitivement ce communiqué ?')) return;
    const { error } = await supabase.from('communications').delete().eq('id', id);
    if (error) { addToast('Erreur : ' + error.message, 'error'); return; }
    addToast('Communiqué supprimé', 'success');
    fetchItems();
  };

  const copyText = async (text: string, confirmation: string) => {
    try {
      await navigator.clipboard.writeText(text);
      addToast(confirmation, 'success');
    } catch {
      addToast('Copie impossible sur ce navigateur', 'error');
    }
  };

  // ---- render -------------------------------------------------------------

  const selectedMembers = form.recipientIds
    .map((id) => membersById.get(id))
    .filter((m): m is Member => Boolean(m));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-serif text-2xl font-semibold text-cream">Communiqués</h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
            Le secrétariat et le pasteur publient les directives de la semaine :
            jeûne, travaux, visites aux malades, informations de département.
            Choisissez qui les reçoit et s’ils passent dans la bande passante.
          </p>
        </div>
        {canPublish && (
          <button onClick={openCreate} className="btn-gold flex items-center gap-2">
            <Plus className="h-4 w-4" /> Nouveau communiqué
          </button>
        )}
      </div>

      {/* Demandes de communiqué des départements (validation) */}
      <CommunicationSubmissionsPanel mode="review" />

      {/* Form panel */}
      {formOpen && (
        <div className="glass rounded-2xl p-6 space-y-6 border border-accent-400/20">
          <div className="flex items-center justify-between">
            <h3 className="font-serif text-lg font-semibold text-cream">
              {editingId ? 'Modifier le communiqué' : 'Nouveau communiqué'}
            </h3>
            <button
              onClick={closeForm}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-line text-muted hover:border-accent-400/40 hover:text-accent-400 transition"
              aria-label="Fermer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* ── Contenu ── */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-muted">Titre <span className="text-red-400">*</span></label>
              <input
                type="text"
                value={form.title}
                onChange={(e) => setField('title', e.target.value)}
                placeholder="Ex : Directives de la semaine"
                className="input-surface w-full px-4 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">Catégorie</label>
              <select
                value={form.category}
                onChange={(e) => setField('category', e.target.value)}
                className="input-surface w-full px-4 py-2.5 text-sm"
              >
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">Statut</label>
              <select
                value={form.status}
                onChange={(e) => setField('status', e.target.value as Status)}
                className="input-surface w-full px-4 py-2.5 text-sm"
              >
                <option value="published">Publié — visible par les destinataires</option>
                <option value="draft">Brouillon — invisible</option>
                <option value="archived">Archivé</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">Valable jusqu’au (optionnel)</label>
              <input
                type="date"
                value={form.expiresAt}
                onChange={(e) => setField('expiresAt', e.target.value)}
                className="input-surface w-full px-4 py-2.5 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-muted">Résumé (bande passante, WhatsApp)</label>
              <input
                type="text"
                value={form.excerpt}
                onChange={(e) => setField('excerpt', e.target.value)}
                placeholder="Une phrase courte reprise dans le message partagé"
                className="input-surface w-full px-4 py-2.5 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-muted">Contenu <span className="text-red-400">*</span></label>
              <textarea
                rows={5}
                value={form.content}
                onChange={(e) => setField('content', e.target.value)}
                placeholder={'Ex :\n— Mardi : jeûne et prière.\n— Mercredi : nettoyage de la cour de l’église.\n— Sœur José est hospitalisée, les visites sont possibles auprès du secrétariat.'}
                className="input-surface w-full px-4 py-2.5 text-sm resize-none"
              />
            </div>
          </div>

          {/* ── Diffusion ── */}
          <div className="border-t border-line pt-5 space-y-4">
            <div className="flex items-center gap-2">
              <Send className="h-4 w-4 text-accent-400" />
              <h4 className="text-sm font-semibold uppercase tracking-[0.12em] text-cream">Diffusion</h4>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">Qui peut le lire</label>
                <select
                  value={form.audience}
                  onChange={(e) => setField('audience', e.target.value as Audience)}
                  className="input-surface w-full px-4 py-2.5 text-sm"
                >
                  <option value="internal">Interne — membres connectés</option>
                  <option value="public">Public — page Communiqués</option>
                  <option value="both">Public + interne</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">Destinataires</label>
                <select
                  value={form.targetScope}
                  onChange={(e) => setField('targetScope', e.target.value as TargetScope)}
                  className="input-surface w-full px-4 py-2.5 text-sm"
                >
                  <option value="all">Tous les membres</option>
                  <option value="department">Un département</option>
                  <option value="selection">Membres choisis</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">Département concerné</label>
                <select
                  value={form.departmentId}
                  onChange={(e) => {
                    setField('departmentId', e.target.value);
                    if (e.target.value) setField('targetScope', 'department');
                  }}
                  className="input-surface w-full px-4 py-2.5 text-sm"
                >
                  <option value="">Toute l’église</option>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
            </div>

            {form.targetScope === 'selection' && (
              <div className="rounded-xl border border-line bg-white/[0.02] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-muted">
                    {selectedMembers.length} membre{selectedMembers.length > 1 ? 's' : ''} sélectionné{selectedMembers.length > 1 ? 's' : ''}
                  </p>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
                    <input
                      type="text"
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder="Rechercher un membre"
                      className="input-surface w-56 py-2 pl-9 pr-3 text-xs"
                    />
                  </div>
                </div>
                {membersUnavailable ? (
                  <p className="text-xs text-amber-300">
                    La liste des membres n’est pas accessible : exécutez le script SQL 34
                    (accès du secrétariat) ou saisissez les numéros ci-dessous.
                  </p>
                ) : (
                  <div className="max-h-52 overflow-y-auto divide-y divide-line/60">
                    {filteredMembers.length === 0 ? (
                      <p className="py-3 text-xs text-muted">Aucun membre trouvé.</p>
                    ) : filteredMembers.map((m) => {
                      const checked = form.recipientIds.includes(m.id);
                      return (
                        <label key={m.id} className="flex cursor-pointer items-center gap-3 py-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleRecipient(m.id)}
                            className="h-4 w-4 rounded border-line accent-evangile-600"
                          />
                          <span className="min-w-0 flex-1 truncate text-sm text-cream">
                            {m.full_name || m.email}
                          </span>
                          <span className="shrink-0 text-xs text-muted">{m.phone || 'sans numéro'}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-muted">
                    Numéros supplémentaires (un par ligne)
                  </label>
                  <textarea
                    rows={2}
                    value={form.extraPhones}
                    onChange={(e) => setField('extraPhones', e.target.value)}
                    placeholder="+243 997 000 000"
                    className="input-surface w-full px-4 py-2.5 text-sm resize-none"
                  />
                </div>
              </div>
            )}

            <div className="rounded-xl border border-line bg-white/[0.02] p-4">
              <label className={`flex items-start gap-3 ${form.audience === 'internal' ? 'opacity-50' : 'cursor-pointer'}`}>
                <input
                  type="checkbox"
                  checked={form.showInMarquee}
                  disabled={form.audience === 'internal'}
                  onChange={(e) => setField('showInMarquee', e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-line accent-evangile-600"
                />
                <span>
                  <span className="flex items-center gap-1.5 text-sm text-cream">
                    <Megaphone className="h-3.5 w-3.5 text-accent-400" /> Garder pour la bande passante
                  </span>
                  <span className="mt-0.5 block text-xs text-muted">
                    Le communiqué défile sous le hero du site. Réservé aux communiqués publics.
                  </span>
                </span>
              </label>
              {form.showInMarquee && form.audience !== 'internal' && (
                <input
                  type="text"
                  value={form.marqueeText}
                  onChange={(e) => setField('marqueeText', e.target.value)}
                  placeholder="Texte court affiché dans la bande (sinon le titre)"
                  className="input-surface mt-3 w-full px-4 py-2.5 text-sm"
                />
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button onClick={closeForm} className="btn-ghost flex items-center gap-2">
              <X className="h-4 w-4" /> Annuler
            </button>
            <button onClick={handleSave} disabled={saving} className="btn-gold flex items-center gap-2 disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {editingId ? 'Mettre à jour' : form.status === 'published' ? 'Publier' : 'Enregistrer'}
            </button>
          </div>
        </div>
      )}

      {/* Items list */}
      {loading ? (
        <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <SkeletonCard key={i} />)}</div>
      ) : items.length === 0 ? (
        <div className="glass rounded-2xl p-12 text-center">
          <p className="text-sm text-muted">
            Aucun communiqué pour le moment. Le secrétariat peut écrire le premier.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const link = shareLink(item.link_token);
            const recipients = recipientsFor(item);
            const departmentName = departments.find((d) => d.id === item.department_id)?.name;
            const isOpen = openDistribution === item.id;
            return (
              <div key={item.id} className="glass rounded-2xl overflow-hidden">
                <div className="p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="truncate font-serif text-base font-semibold text-cream">{item.title}</h4>
                        <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest ${
                          item.status === 'published'
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : item.status === 'draft'
                              ? 'bg-white/10 text-muted'
                              : 'bg-amber-500/15 text-amber-300'
                        }`}>
                          {item.status === 'published' ? 'Publié' : item.status === 'draft' ? 'Brouillon' : 'Archivé'}
                        </span>
                        <span className="rounded-full bg-accent-400/20 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-accent-400">
                          {item.category || 'Général'}
                        </span>
                        {item.show_in_marquee && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-evangile-600/20 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-cream">
                            <Megaphone className="h-3 w-3" /> Bande
                          </span>
                        )}
                      </div>
                      {item.excerpt && <p className="mt-1 line-clamp-1 text-xs text-cream/50">{item.excerpt}</p>}
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                        <span>{AUDIENCE_LABEL[item.audience ?? 'public']}</span>
                        <span className="flex items-center gap-1">
                          {item.target_scope === 'department' ? <Building2 className="h-3 w-3" /> : <Users className="h-3 w-3" />}
                          {item.target_scope === 'department'
                            ? departmentName ?? 'Département'
                            : TARGET_LABEL[item.target_scope ?? 'all']}
                        </span>
                        <span>
                          {recipients.length} destinataire{recipients.length > 1 ? 's' : ''} joignable{recipients.length > 1 ? 's' : ''}
                        </span>
                        {readCounts[item.id] ? <span>{readCounts[item.id]} lecture{readCounts[item.id] > 1 ? 's' : ''}</span> : null}
                        <span>{formatDate(item.published_at)}</span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        onClick={() => setOpenDistribution(isOpen ? null : item.id)}
                        title="Diffuser le lien"
                        className={`flex h-9 w-9 items-center justify-center rounded-xl border transition ${
                          isOpen
                            ? 'border-accent-400/50 text-accent-400'
                            : 'border-line text-muted hover:border-accent-400/40 hover:text-accent-400'
                        }`}
                      >
                        <Send className="h-4 w-4" />
                      </button>
                      {canPublish && (
                        <>
                          <button
                            onClick={() => toggleStatus(item)}
                            title={item.status === 'published' ? 'Repasser en brouillon' : 'Publier'}
                            className="flex h-9 w-9 items-center justify-center rounded-xl border border-line text-muted transition hover:border-accent-400/40 hover:text-accent-400"
                          >
                            {item.status === 'published' ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                          </button>
                          <button
                            onClick={() => openEdit(item)}
                            title="Modifier"
                            className="flex h-9 w-9 items-center justify-center rounded-xl border border-line text-muted transition hover:border-accent-400/40 hover:text-accent-400"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            onClick={() => handleDelete(item.id)}
                            title="Supprimer"
                            className="flex h-9 w-9 items-center justify-center rounded-xl border border-line text-muted transition hover:border-red-400/40 hover:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {isOpen && (
                  <div className="border-t border-line bg-white/[0.02] p-4 space-y-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-muted">Lien à partager</label>
                      <div className="flex flex-wrap gap-2">
                        <input
                          readOnly
                          value={link}
                          onFocus={(e) => e.currentTarget.select()}
                          className="input-surface min-w-0 flex-1 px-3 py-2 text-xs"
                        />
                        <button
                          onClick={() => copyText(link, 'Lien copié')}
                          className="btn-ghost flex items-center gap-2 px-3 py-2 text-xs"
                        >
                          <Link2 className="h-3.5 w-3.5" /> Copier le lien
                        </button>
                        <a
                          href={link}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-ghost flex items-center gap-2 px-3 py-2 text-xs"
                        >
                          Ouvrir
                        </a>
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-medium text-muted">Message WhatsApp</label>
                        <button
                          onClick={() => copyText(whatsappMessage(item, link), 'Message copié')}
                          className="btn-ghost flex items-center gap-1.5 px-2.5 py-1.5 text-[10px] uppercase tracking-[0.12em]"
                        >
                          <Copy className="h-3 w-3" /> Copier le message
                        </button>
                      </div>
                      <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded-lg border border-line bg-bg/60 p-3 text-xs text-cream/80">
                        {whatsappMessage(item, link)}
                      </pre>
                    </div>

                    <div>
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-medium text-muted">
                          Destinataires ({recipients.length})
                        </label>
                        {recipients.length > 0 && (
                          <button
                            onClick={() => copyText(recipients.map((r) => r.phone).join('\n'), 'Numéros copiés')}
                            className="btn-ghost flex items-center gap-1.5 px-2.5 py-1.5 text-[10px] uppercase tracking-[0.12em]"
                          >
                            <Copy className="h-3 w-3" /> Copier les numéros
                          </button>
                        )}
                      </div>
                      {recipients.length === 0 ? (
                        <p className="text-xs text-muted">
                          Aucun numéro pour ces destinataires. Ajoutez des numéros dans le communiqué.
                        </p>
                      ) : (
                        <div className="max-h-56 overflow-y-auto divide-y divide-line/60">
                          {recipients.map((r, idx) => {
                            const number = whatsappNumber(r.phone);
                            return (
                              <div key={`${r.phone}-${idx}`} className="flex items-center justify-between gap-3 py-2">
                                <div className="min-w-0">
                                  <p className="truncate text-sm text-cream">{r.name}</p>
                                  <p className="text-[11px] text-muted">{r.phone}</p>
                                </div>
                                {number ? (
                                  <a
                                    href={`https://wa.me/${number}?text=${encodeURIComponent(whatsappMessage(item, link))}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="btn-ghost flex shrink-0 items-center gap-1.5 px-2.5 py-1.5 text-[10px] uppercase tracking-[0.12em]"
                                  >
                                    <Send className="h-3 w-3" /> WhatsApp
                                  </a>
                                ) : (
                                  <span className="text-[10px] uppercase tracking-widest text-muted">
                                    <Check className="mr-1 inline h-3 w-3" /> à saisir
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
