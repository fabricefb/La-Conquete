import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../../lib/supabase';
import { useToast } from '../../../contexts/ToastContext';
import { useAuth } from '../../../contexts/AuthContext';
import { Shield, Ban, ShieldCheck, Search, Loader2, Users, AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Building2, Clock, UserPlus, Mail, Phone, Calendar, Activity, AlertCircle, RefreshCw, Eye, X, XCircle, CheckCircle, Crown, UserCog, Heart, MapPin, Trash2 } from 'lucide-react';
import { ROLE_LABELS, PASTOR_CATEGORY_LABELS, ROLE_LEVELS } from '../../../types';
import { isLocalAdminSession } from '../../../lib/localBackend';

/* ── Pending requests counter for member detail ────────────── */
function UserPendingCounts({ userId }: { userId: string }) {
  const [counts, setCounts] = useState({ prayers: 0, visits: 0, deptReqs: 0 });
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [prayers, visits, deptReqs] = await Promise.all([
          /* Deux vocabulaires coexistent (« answered » et « repondu ») :
             seule la lecture négative des deux évite de compter une prière
             déjà traitée comme encore en attente. */
          supabase.from('prayer_requests').select('id', { count: 'exact', head: true })
            .eq('user_id', userId).or('status.is.null,status.not.in.(answered,repondu)'),
          /* La table cloud nomme le demandeur `requester_id` (pas user_id). */
          supabase.from('visit_requests').select('id', { count: 'exact', head: true })
            .eq('requester_id', userId).eq('status', 'en_attente'),
          supabase.from('department_requests').select('id', { count: 'exact', head: true })
            .eq('user_id', userId).eq('status', 'en_attente'),
        ]);
        if (!cancelled) {
          if (prayers.error || visits.error || deptReqs.error) {
            setUnavailable(true);
          } else {
            setCounts({
              prayers: prayers.count ?? 0,
              visits: visits.count ?? 0,
              deptReqs: deptReqs.count ?? 0,
            });
          }
        }
      } catch {
        if (!cancelled) setUnavailable(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [userId]);

  const total = counts.prayers + counts.visits + counts.deptReqs;

  if (loading) return <div className="animate-pulse h-6 rounded bg-white/3 mt-2" />;
  if (unavailable) {
    return <p className="mt-2 text-[10px] text-amber-400/80">Compteurs de demandes indisponibles.</p>;
  }
  if (total === 0) return null;

  return (
    <div className="grid grid-cols-3 gap-2 mt-2">
      {counts.prayers > 0 && (
        <div className="rounded-lg bg-rose-500/10 p-2.5 text-center">
          <Heart className="h-3.5 w-3.5 text-rose-400 mx-auto mb-1" />
          <p className="text-sm font-bold text-rose-300">{counts.prayers}</p>
          <p className="text-[9px] text-rose-300/70">Prière{counts.prayers > 1 ? 's' : ''}</p>
        </div>
      )}
      {counts.visits > 0 && (
        <div className="rounded-lg bg-amber-500/10 p-2.5 text-center">
          <MapPin className="h-3.5 w-3.5 text-amber-400 mx-auto mb-1" />
          <p className="text-sm font-bold text-amber-300">{counts.visits}</p>
          <p className="text-[9px] text-amber-300/70">Visite{counts.visits > 1 ? 's' : ''}</p>
        </div>
      )}
      {counts.deptReqs > 0 && (
        <div className="rounded-lg bg-blue-500/10 p-2.5 text-center">
          <UserPlus className="h-3.5 w-3.5 text-blue-400 mx-auto mb-1" />
          <p className="text-sm font-bold text-blue-300">{counts.deptReqs}</p>
          <p className="text-[9px] text-blue-300/70">Département</p>
        </div>
      )}
    </div>
  );
}

interface UserProfileExt {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  is_admin: boolean;
  role_level: number;
  pastor_category: string | null;
  is_principal_pastor: boolean;
  is_blocked: boolean;
  blocked_at: string | null;
  blocked_reason: string | null;
  last_seen_at: string | null;
  onboarding_completed: boolean;
  church_status?: 'member' | 'visitor' | 'seeker' | null;
  created_at: string;
}

interface UserDetail {
  departments: { department_id: string; department_name: string; role_in_dept: string; position_name?: string; joined_at: string }[];
  recentActivity: { id: string; type: string; title: string; created_at: string; is_read: boolean }[];
  roleRequests: { id: string; requested_role: string; status: string; created_at: string; motivation?: string | null }[];
  deptRequests: { id: string; department_name: string; status: string; created_at: string }[];
}

const STATUS_COLORS: Record<string, string> = {
  true: 'bg-red-500/20 text-red-400',
  false: 'bg-green-500/20 text-green-400',
};

/* Vocabulaire réel de la base cloud : requested_role ∈ member | servant | chief,
   status ∈ pending | approved | rejected. Les clés pastorales restent gérées
   pour les demandes déjà enregistrées ou créées en mode local. */
const ROLE_TARGETS: Record<string, { level: number; label: string; category?: string | null; memberStatus?: boolean }> = {
  member: { level: 1, label: 'Membre', memberStatus: true },
  servant: { level: 1, label: 'Serviteur', memberStatus: true },
  chief: { level: 3, label: 'Chef de département' },
  ancien: { level: 4, label: 'Ancien', category: 'ancien' },
  diacre: { level: 4, label: 'Diacre', category: 'diacre' },
  collaborateur: { level: 4, label: 'Collaborateur', category: 'collaborateur' },
  assistant_pastor: { level: 4, label: 'Assistant pasteur', category: 'assistant_pastor' },
  pastor_assoc: { level: 4, label: 'Pasteur associé', category: 'pastor_assoc' },
};

const DECIDED_STATUSES = ['approved', 'approuve', 'rejected', 'refuse'];
const roleLabel = (role: string) => ROLE_TARGETS[role]?.label || role;

function RoleRequestSection() {
  const { addToast } = useToast();
  const { profile: adminProfile, isFullAdmin } = useAuth();
  const [requests, setRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    loadRequests();
  }, []);

  async function loadRequests() {
    setLoading(true);
    /* Pas de jointure imbriquée ici : role_requests pointe deux fois vers
       user_profiles (demandeur et réviseur), PostgREST refuse l'ambiguïté
       (PGRST201). Les profils sont donc lus en second.
       Le statut est filtré côté client : la base cloud écrit « pending »
       là où le mode local historique écrivait « en_attente ». */
    const { data, error } = await supabase
      .from('role_requests')
      .select('id, user_id, requested_role, motivation, status, created_at')
      .order('created_at', { ascending: true });
    if (error) {
      setLoadFailed(true);
      setRequests([]);
      setLoading(false);
      return;
    }

    const rows = ((data || []) as any[]).filter((row) => !DECIDED_STATUSES.includes(row.status));
    const userIds = [...new Set(rows.map((row) => row.user_id).filter(Boolean))];
    const profiles: Record<string, any> = {};
    let profilesFailed = false;
    if (userIds.length > 0) {
      const { data: profs, error: profError } = await supabase
        .from('user_profiles')
        .select('id, full_name, email, role_level')
        .in('id', userIds);
      if (profError) profilesFailed = true;
      for (const p of (profs || []) as any[]) profiles[p.id] = p;
    }

    setLoadFailed(profilesFailed);
    setRequests(rows.map((row) => ({ ...row, user_profiles: profiles[row.user_id] || null })));
    setLoading(false);
  }

  async function handleAction(id: string, approve: boolean) {
    setProcessing(id);
    try {
      /* Lire la demande AVANT de changer son statut : une fois traitée,
         la ligne peut sortir du filtre « en_attente » et devenir illisible,
         ce qui laissait croire à une approbation alors que le rôle n'était
         jamais attribué. */
      const { data: req, error: readError } = await supabase
        .from('role_requests')
        .select('user_id, requested_role')
        .eq('id', id)
        .single();
      if (readError || !req) throw new Error('Demande introuvable ou inaccessible.');

      if (approve) {
        const target = ROLE_TARGETS[req.requested_role];
        if (!target) throw new Error(`Rôle inconnu « ${req.requested_role} » : aucun rôle n'a été modifié.`);

        /* Lecture préalable : approuver une demande de membre ne doit jamais
           rétrograder un chef ou un pasteur déjà en place. */
        const { data: current, error: currentError } = await supabase
          .from('user_profiles')
          .select('role_level')
          .eq('id', req.user_id)
          .single();
        if (currentError) throw new Error(`Profil inaccessible : ${currentError.message}`);

        const patch: Record<string, unknown> = {
          role_level: Math.max((current as any)?.role_level ?? 0, target.level),
        };
        if (target.category) patch.pastor_category = target.category;
        if (target.memberStatus) patch.church_status = 'member';

        const { error: roleError } = await supabase
          .from('user_profiles')
          .update(patch)
          .eq('id', req.user_id);
        if (roleError) throw new Error(`Rôle non enregistré : ${roleError.message}`);
      }

      const { error } = await supabase.from('role_requests').update({
        status: approve ? 'approved' : 'rejected',
        reviewed_by: adminProfile?.id,
        reviewed_at: new Date().toISOString(),
      }).eq('id', id);
      if (error) throw error;

      if (approve) {
        await supabase.rpc('create_notification', {
          p_user_id: req.user_id,
          p_type: 'role_approved',
          p_title: 'Rôle pastoral approuvé',
          p_body: `Votre demande de rôle "${roleLabel(req.requested_role)}" a été approuvée.`,
          p_link: '#dashboard',
        });
        addToast('Demande approuvée et rôle assigné.', 'success');
      } else {
        await supabase.rpc('create_notification', {
          p_user_id: req.user_id,
          p_type: 'role_rejected',
          p_title: 'Demande de rôle refusée',
          p_body: `Votre demande de rôle "${roleLabel(req.requested_role)}" n'a pas pu être acceptée.`,
          p_link: '#dashboard',
        });
        addToast('Demande refusée.', 'info');
      }

      loadRequests();
    } catch (err: any) {
      addToast(err.message || 'Erreur', 'error');
      loadRequests();
    } finally {
      setProcessing(null);
    }
  }

  if (loading) return <div className="animate-pulse h-20 bg-white/5 rounded-xl mb-6" />;
  if (requests.length === 0) {
    if (!loadFailed) return null;
    return (
      <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 mb-6">
        <p className="text-sm font-medium text-amber-300">Demandes de rôle non chargées.</p>
        <p className="mt-1 text-xs text-muted">Droits d'accès insuffisants ou base indisponible.</p>
      </div>
    );
  }

  return (
    <div className="glass rounded-xl p-5 mb-6 border-amber-500/20">
      <h3 className="text-sm font-semibold text-amber-400 mb-4 flex items-center gap-2">
        <Shield className="h-4 w-4" />
        Demandes de rôle ({requests.length})
      </h3>
      <div className="space-y-3">
        {requests.map((req) => (
          <div key={req.id} className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-lg bg-white/3">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-cream">{req.user_profiles?.full_name || 'Inconnu'}</p>
              <p className="text-xs text-muted">{req.user_profiles?.email} · {roleLabel(req.requested_role)}</p>
              {req.motivation && <p className="text-xs text-muted/70 mt-1 line-clamp-2">{req.motivation}</p>}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {isFullAdmin && (
                <>
                  <button onClick={() => handleAction(req.id, true)} disabled={processing === req.id} className="px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs font-medium text-emerald-400 hover:bg-emerald-500/20 transition disabled:opacity-50">
                    {processing === req.id ? '...' : 'Approuver'}
                  </button>
                  <button onClick={() => handleAction(req.id, false)} disabled={processing === req.id} className="px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/20 text-xs font-medium text-red-400 hover:bg-red-500/20 transition disabled:opacity-50">
                    Refuser
                  </button>
                </>
              )}
              {!isFullAdmin && (
                <span className="text-[10px] text-muted italic">Lecture seule</span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function UsersTab() {
  const { addToast } = useToast();
  const { profile: adminProfile, isFullAdmin } = useAuth();
  const [users, setUsers] = useState<UserProfileExt[]>([]);
  const [pendingDepts, setPendingDepts] = useState<Record<string, { id: string; name: string }[]>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filterRole, setFilterRole] = useState<string>('all');
  const [blockModal, setBlockModal] = useState<{ userId: string; userName: string; isBlocked: boolean } | null>(null);
  const [deleteModal, setDeleteModal] = useState<{ userId: string; userName: string } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [blockReason, setBlockReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [roleModal, setRoleModal] = useState<{ userId: string; userName: string; currentLevel: number; currentCategory: string | null; isAdmin: boolean; isPrincipal: boolean } | null>(null);
  const [roleSaving, setRoleSaving] = useState(false);
  const [chefDeptOpen, setChefDeptOpen] = useState(false);
  const [departments, setDepartments] = useState<{ id: string; name: string; leader_id: string | null }[]>([]);
  const [departmentsLoaded, setDepartmentsLoaded] = useState(false);
  const [departmentsError, setDepartmentsError] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [userDetail, setUserDetail] = useState<UserDetail>({ departments: [], recentActivity: [], roleRequests: [], deptRequests: [] });
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [deptReqProcessing, setDeptReqProcessing] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<'name' | 'role' | 'created' | 'last_seen'>('created');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);

  useEffect(() => { setPage(1); }, [search, filterRole]);

  // ── Approuver/Refuser une demande de département depuis le panneau détail ──
  const handleDeptRequestAction = async (reqId: string, deptName: string, approve: boolean) => {
    if (!selectedUserId) return;
    setDeptReqProcessing(reqId);
    try {
      /* department_id lu avant l'update : après passage en « accepte », la
         ligne peut ne plus être lisible et le membre n'était jamais ajouté. */
      const { data: reqData, error: readError } = await supabase
        .from('department_requests')
        .select('department_id')
        .eq('id', reqId)
        .single();
      if (readError || !reqData) throw new Error('Demande introuvable ou inaccessible.');

      if (approve) {
        const { error: memberError } = await supabase.from('department_members').upsert({
          user_id: selectedUserId,
          department_id: reqData.department_id,
          role_in_dept: 'member',
          is_active: true,
        }, { onConflict: 'user_id,department_id' });
        if (memberError) throw new Error(`Membre non ajouté au département : ${memberError.message}`);
      }

      const { error } = await supabase.from('department_requests').update({
        status: approve ? 'accepte' : 'refuse',
        responded_by: adminProfile?.id,
        responded_at: new Date().toISOString(),
      }).eq('id', reqId);
      if (error) throw error;

      if (approve) {
        await supabase.rpc('create_notification', {
          p_user_id: selectedUserId,
          p_type: 'dept_approved',
          p_title: 'Demande de département acceptée',
          p_body: `Votre demande pour rejoindre "${deptName}" a été acceptée. Bienvenue !`,
          p_link: '#dashboard',
        });
        addToast(`Membre ajouté au département "${deptName}".`, 'success');
      } else {
        await supabase.rpc('create_notification', {
          p_user_id: selectedUserId,
          p_type: 'dept_rejected',
          p_title: 'Demande de département refusée',
          p_body: `Votre demande pour rejoindre "${deptName}" n'a pas été acceptée.`,
          p_link: '#dashboard',
        });
        addToast('Demande refusée.', 'info');
      }

      // Rafraîchir le panneau détail et les badges de la liste
      fetchUserDetail(selectedUserId);
      fetchUsers();
    } catch (err: any) {
      addToast(err.message || 'Erreur', 'error');
      fetchUserDetail(selectedUserId);
    } finally {
      setDeptReqProcessing(null);
    }
  };

  const fetchUserDetail = useCallback(async (userId: string) => {
    setDetailLoading(true);
    setDetailError(null);
    setSelectedUserId(userId);
    try {
      const [deptRes, actRes, roleReqRes, deptReqRes] = await Promise.all([
        supabase
          .from('department_members')
          .select('department_id, role_in_dept, position_id, joined_at, departments(name), positions(name)')
          .eq('user_id', userId)
          .eq('is_active', true),
        supabase
          .from('notifications')
          .select('id, type, title, created_at, is_read')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(10),
        supabase
          .from('role_requests')
          .select('id, requested_role, status, created_at, motivation')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(5),
        supabase
          .from('department_requests')
          .select('id, status, created_at, departments(name)')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(5),
      ]);

      const depts = (deptRes.data || []).map((d: any) => ({
        department_id: d.department_id,
        department_name: d.departments?.name || 'Inconnu',
        role_in_dept: d.role_in_dept,
        position_name: d.positions?.name || null,
        joined_at: d.joined_at,
      }));

      const activity = (actRes.data || []).map((a: any) => ({
        id: a.id,
        type: a.type || 'info',
        title: a.title,
        created_at: a.created_at,
        is_read: a.is_read,
      }));

      const roleReqs = (roleReqRes.data || []).map((r: any) => ({
        id: r.id,
        requested_role: r.requested_role,
        status: r.status,
        created_at: r.created_at,
        motivation: r.motivation,
      }));

      const deptReqs = (deptReqRes.data || []).map((r: any) => ({
        id: r.id,
        department_name: r.departments?.name || 'Inconnu',
        status: r.status,
        created_at: r.created_at,
      }));

      setUserDetail({ departments: depts, recentActivity: activity, roleRequests: roleReqs, deptRequests: deptReqs });

      /* Sans cela, un refus de lecture (RLS) se présentait comme un profil
         vide : « aucun département », « aucune activité ». */
      const missing: string[] = [];
      if (deptRes.error) missing.push('départements');
      if (actRes.error) missing.push('activité');
      if (roleReqRes.error) missing.push('demandes de rôle');
      if (deptReqRes.error) missing.push('demandes de département');
      if (missing.length > 0) {
        setDetailError(`Non chargé (droits d'accès) : ${missing.join(', ')}.`);
      }
    } catch {
      setDetailError('Détails du membre indisponibles.');
    }
    setDetailLoading(false);
  }, []);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        setLoadError(`${error.message}${error.code ? ` (${error.code})` : ''}`);
        addToast('Erreur lors du chargement des utilisateurs', 'error');
        return;
      }
      setLoadError(null);

      // Try to detect "online" users by checking recent last_seen_at (within 5 min)
      const now = new Date();
      const enriched = (data as any[]).map(u => ({
        ...u,
        is_online: u.last_seen_at && (now.getTime() - new Date(u.last_seen_at).getTime()) < 5 * 60 * 1000,
      }));

      setUsers(enriched);

      // Demandes de département en attente (les deux départements ouverts)
      const { data: reqs, error: reqsError } = await supabase
        .from('department_requests')
        .select('id, user_id, department_id, departments(name)')
        .eq('status', 'en_attente');

      if (reqsError) {
        setPendingDepts({});
        setLoadError(`Demandes de département non chargées : ${reqsError.message}${reqsError.code ? ` (${reqsError.code})` : ''}`);
        return;
      }

      const grouped: Record<string, { id: string; name: string }[]> = {};
      for (const r of (reqs || []) as any[]) {
        grouped[r.user_id] = [
          ...(grouped[r.user_id] || []),
          { id: r.id, name: r.departments?.name || 'Département' },
        ];
      }
      setPendingDepts(grouped);
    } catch {
      setLoadError('Erreur de connexion');
      addToast('Erreur de connexion', 'error');
    } finally {
      /* Sans finally, les retours anticipés ci-dessus laissaient la page
         bloquée sur son indicateur de chargement. */
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => { fetchUsers(); }, [fetchUsers]);

  useEffect(() => {
    supabase
      .from('departments')
      .select('id, name, leader_id')
      .order('name')
      .then(({ data, error }) => {
        setDepartments((data as any[]) || []);
        setDepartmentsLoaded(true);
        if (error) setDepartmentsError(true);
      });
  }, []);

  const statusOf = (u: UserProfileExt) => u.church_status || 'member';
  /* Un profil sans nom reste identifiable : l'adresse email sert de secours. */
  const displayName = (u: UserProfileExt) =>
    u.full_name?.trim() || u.email?.split('@')[0] || 'Utilisateur';
  const pendingDeptCount = Object.values(pendingDepts).reduce((n, list) => n + list.length, 0);

  // Filter
  const filtered = users.filter(u => {
    const matchSearch = !search ||
      (u.full_name || '').toLowerCase().includes(search.toLowerCase()) ||
      (u.email || '').toLowerCase().includes(search.toLowerCase()) ||
      (u.phone || '').toLowerCase().includes(search.toLowerCase());
    const matchRole = filterRole === 'all' ||
      (filterRole === 'admin' && u.is_admin) ||
      (filterRole === 'blocked' && u.is_blocked) ||
      (filterRole === 'online' && (u as any).is_online) ||
      (filterRole === 'visitors' && statusOf(u) !== 'member') ||
      (filterRole === 'members' && statusOf(u) === 'member') ||
      (filterRole === 'deptRequests' && (pendingDepts[u.id] || []).length > 0);
    return matchSearch && matchRole;
  });

  /* Grille type tableur : tri par colonne puis pagination. */
  const sorted = [...filtered].sort((a, b) => {
    const dir = sortDir === 'asc' ? 1 : -1;
    if (sortKey === 'name') {
      return displayName(a).localeCompare(displayName(b), 'fr', { sensitivity: 'base' }) * dir;
    }
    if (sortKey === 'role') return ((a.role_level ?? 0) - (b.role_level ?? 0)) * dir;
    if (sortKey === 'last_seen') {
      const av = a.last_seen_at ? Date.parse(a.last_seen_at) : 0;
      const bv = b.last_seen_at ? Date.parse(b.last_seen_at) : 0;
      return (av - bv) * dir;
    }
    return (Date.parse(a.created_at) - Date.parse(b.created_at)) * dir;
  });

  const totalPages = Math.max(1, Math.ceil(sorted.length / perPage));
  const currentPage = Math.min(page, totalPages);
  const pageRows = sorted.slice((currentPage - 1) * perPage, currentPage * perPage);

  const changeSort = (key: typeof sortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortKey(key); setSortDir(key === 'name' ? 'asc' : 'desc'); }
    setPage(1);
  };

  const SortHead = ({ label, sortAs, className = '' }: { label: string; sortAs: typeof sortKey; className?: string }) => (
    <th className={`whitespace-nowrap px-3 py-2 text-left font-semibold text-muted ${className}`}>
      <button type="button" onClick={() => changeSort(sortAs)} className="inline-flex items-center gap-1 transition-colors hover:text-cream">
        {label}
        {sortKey === sortAs && (
          <ChevronDown className={`h-3 w-3 transition-transform ${sortDir === 'asc' ? 'rotate-180' : ''}`} />
        )}
      </button>
    </th>
  );

  const toggleBlock = async () => {
    if (!blockModal) return;
    setSaving(true);
    try {
      const { error } = await supabase
        .from('user_profiles')
        .update({
          is_blocked: !blockModal.isBlocked,
          blocked_at: !blockModal.isBlocked ? new Date().toISOString() : null,
          blocked_reason: !blockModal.isBlocked ? blockReason || 'Blocage administratif' : null,
        })
        .eq('id', blockModal.userId);

      if (error) throw error;
      addToast(
        blockModal.isBlocked ? `${blockModal.userName} débloqué` : `${blockModal.userName} bloqué`,
        'success'
      );
      setBlockModal(null);
      setBlockReason('');
      fetchUsers();
    } catch (err: any) {
      addToast(err.message || 'Erreur lors du changement de statut', 'error');
    }
    setSaving(false);
  };

  /* Suppression intégrale : le compte d'authentification ne peut pas être
     supprimé avec la clé publique, la fonction SQL `admin_delete_member`
     s'en charge côté base (vérification admin incluse). */
  const deleteMember = async () => {
    if (!deleteModal || deleteConfirm.trim().toUpperCase() !== 'SUPPRIMER') return;
    setDeleting(true);
    try {
      const { data, error } = await supabase.rpc('admin_delete_member', { p_user_id: deleteModal.userId });
      if (error) throw error;

      const counts = ((data as any)?.deleted ?? {}) as Record<string, number>;
      const total = Object.values(counts).reduce((n, v) => n + Number(v || 0), 0);

      addToast(
        `${deleteModal.userName} supprimé définitivement${total > 0 ? ` — ${total} élément${total > 1 ? 's' : ''} effacé${total > 1 ? 's' : ''}` : ''}.`,
        'success',
      );
      setDeleteModal(null);
      setDeleteConfirm('');
      setSelectedUserId(null);
      fetchUsers();
    } catch (err: any) {
      const message = `${err?.message || ''} ${err?.details || ''}`;
      const missingFunction =
        err?.code === 'PGRST202' ||
        err?.code === '42883' ||
        /could not find the function|function .* does not exist|schema cache/i.test(message);
      addToast(
        missingFunction
          ? "Suppression indisponible : exécutez la migration 20261030000000 dans Supabase, puis réessayez."
          : err?.message || 'Suppression impossible.',
        'error',
      );
    } finally {
      setDeleting(false);
    }
  };

  const assignRole = async (
    roleLevel: number,
    pastorCat: string | null,
    makeAdmin: boolean,
    makePrincipal: boolean,
    deptId?: string,
  ) => {
    if (!roleModal) return;
    setRoleSaving(true);
    try {
      const updates: any = {
        role_level: roleLevel,
        pastor_category: pastorCat,
        is_admin: makeAdmin,
        is_principal_pastor: makePrincipal,
      };

      const { error } = await supabase.from('user_profiles').update(updates).eq('id', roleModal.userId);
      if (error) throw error;

      // Chef de département : leadership porté par department_members + departments.leader_id
      /* Chaque écriture est vérifiée : sans cela, un refus RLS laissait
         afficher « rôle attribué » alors qu'aucun département n'était
         réellement confié. */
      const deptFail = (res: { error: { message: string } | null }, step: string) => {
        if (res.error) throw new Error(`Rôle enregistré, mais ${step} : ${res.error.message}`);
      };

      if (deptId) {
        // L'ancien chef de ce département redescend membre
        deptFail(await supabase
          .from('department_members')
          .update({ role_in_dept: 'member' })
          .eq('department_id', deptId)
          .eq('role_in_dept', 'leader')
          .neq('user_id', roleModal.userId), "l'ancien chef n'a pas été rétrogradé");

        deptFail(await supabase
          .from('department_members')
          .update({ role_in_dept: 'member' })
          .eq('user_id', roleModal.userId)
          .eq('role_in_dept', 'leader')
          .neq('department_id', deptId), 'son autre département est resté sous sa direction');

        const { data: member, error: memberReadError } = await supabase
          .from('department_members')
          .select('id')
          .eq('user_id', roleModal.userId)
          .eq('department_id', deptId)
          .maybeSingle();
        deptFail({ error: memberReadError }, "son adhésion au département n'a pas pu être lue");

        if (member?.id) {
          deptFail(await supabase
            .from('department_members')
            .update({ role_in_dept: 'leader', is_active: true })
            .eq('id', member.id), "sa promotion de chef n'a pas été enregistrée");
        } else {
          deptFail(await supabase.from('department_members').insert({
            user_id: roleModal.userId,
            department_id: deptId,
            role_in_dept: 'leader',
            is_active: true,
          }), "son adhésion au département n'a pas été créée");
        }

        deptFail(await supabase.from('departments').update({ leader_id: null }).eq('id', deptId).neq('leader_id', roleModal.userId), "l'ancien chef n'a pas été détaché");
        deptFail(await supabase.from('departments').update({ leader_id: null }).eq('leader_id', roleModal.userId), "son ancien département n'a pas été détaché");
        deptFail(await supabase.from('departments').update({ leader_id: roleModal.userId }).eq('id', deptId), "le chef n'a pas été enregistré sur le département");
      } else if (roleLevel !== ROLE_LEVELS.DEPT_LEADER) {
        deptFail(await supabase
          .from('department_members')
          .update({ role_in_dept: 'member' })
          .eq('user_id', roleModal.userId)
          .eq('role_in_dept', 'leader'), "sa fonction de chef n'a pas été retirée");
        deptFail(await supabase.from('departments').update({ leader_id: null }).eq('leader_id', roleModal.userId), "il reste référencé comme chef de département");
      }

      const roleNames: Record<string, string> = {
        '0': 'Visiteur', '1': 'Membre', '3': 'Chef de département',
        '4_ancien': 'Ancien', '4_diacre': 'Diacre', '4_collaborateur': 'Collaborateur',
        '4_secretaire': 'Secrétaire', '4_assistant_pastor': 'Pasteur associé',
        '5_principal': 'Pasteur principal', '6': 'Admin',
      };
      const key = makePrincipal ? '5_principal' : pastorCat ? `4_${pastorCat}` : String(roleLevel);
      const deptName = deptId ? departments.find((d) => d.id === deptId)?.name : null;
      const label = roleNames[key] || 'Rôle mis à jour';
      addToast(`${roleModal.userName} → ${label}${deptName ? ` (${deptName})` : ''}`, 'success');

      // Notifier l'utilisateur (RPC SECURITY DEFINER : l'insert direct est bloqué par la RLS)
      await supabase.rpc('create_notification', {
        p_user_id: roleModal.userId,
        p_type: 'role_approved',
        p_title: 'Votre rôle a été mis à jour',
        p_body: `Vous êtes maintenant ${label}${deptName ? ` — département ${deptName}` : ''}.`,
        p_link: '#dashboard',
      });

      setRoleModal(null);
      setChefDeptOpen(false);
      fetchUsers();
      if (selectedUserId === roleModal.userId) fetchUserDetail(selectedUserId);
    } catch (err: any) {
      addToast(err.message || 'Erreur', 'error');
      /* Une partie des écritures peut avoir abouti : la liste doit refléter
         l'état réel plutôt que la valeur d'avant l'action. */
      fetchUsers();
      if (selectedUserId === roleModal.userId) fetchUserDetail(selectedUserId);
    }
    setRoleSaving(false);
  };

  const getRoleBadge = (u: UserProfileExt) => {
    if (u.is_blocked) return <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-red-400">Bloqué</span>;
    if (u.is_admin) return <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-red-300">Admin</span>;
    if (u.is_principal_pastor) return <span className="rounded-full bg-yellow-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-yellow-300">Pasteur Principal</span>;
    if (u.pastor_category) return <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-300">{PASTOR_CATEGORY_LABELS[u.pastor_category as keyof typeof PASTOR_CATEGORY_LABELS] || u.pastor_category}</span>;
    if (u.role_level >= 3) return <span className="rounded-full bg-blue-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-blue-300">{ROLE_LABELS[u.role_level] || 'Membre'}</span>;

    const pending = pendingDepts[u.id] || [];
    if (pending.length > 0) {
      return (
        <span className="flex flex-wrap items-center gap-1">
          {pending.map(p => (
            <span key={p.id} className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-300">
              Demande {p.name}
            </span>
          ))}
        </span>
      );
    }
    if (statusOf(u) === 'seeker') return <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-sky-300">En découverte</span>;
    if (statusOf(u) === 'visitor') return <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-sky-300">Visiteur</span>;
    return <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-300">Membre simple</span>;
  };

  return (
    <div className="space-y-6">
      {/* Pending Role Requests */}
      <RoleRequestSection />

      <div>
        <h2 className="font-serif text-2xl font-semibold text-cream">Utilisateurs</h2>
        <p className="text-sm text-muted mt-1">
          {users.filter((u: any) => u.is_online).length} en ligne &middot; {users.length} total
        </p>
      </div>

      {loadError && (
        <div className="rounded-xl border border-red-500/25 bg-red-500/5 p-4">
          <p className="text-sm font-medium text-red-300">Chargement incomplet.</p>
          <p className="mt-1 break-words text-xs text-muted">{loadError}</p>
        </div>
      )}

      {!loading && !loadError && users.length <= 1 && !isLocalAdminSession() && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-4">
          <p className="text-sm font-medium text-amber-300">
            Un seul profil est visible : la base filtre encore les autres comptes.
          </p>
          <p className="mt-1 text-xs text-muted">
            Exécutez le script <code className="text-amber-400">31_admin_visibility_rls.sql</code> dans
            Supabase (SQL Editor). Il autorise l'administration à lire tous les profils, les
            messages et les demandes, puis rechargez cette page.
          </p>
          <button onClick={() => fetchUsers()} className="btn-ghost mt-3 px-3 py-1.5 text-xs">
            Réessayer
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="glass rounded-2xl p-4 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Rechercher par nom, email ou téléphone..."
            className="input-surface w-full pl-9 pr-4 py-2.5 text-sm"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { value: 'all', label: 'Tous' },
            { value: 'online', label: 'En ligne' },
            { value: 'visitors', label: 'Visiteurs' },
            { value: 'members', label: 'Membres' },
            { value: 'deptRequests', label: `Demandes (${pendingDeptCount})` },
            { value: 'admin', label: 'Admins' },
            { value: 'blocked', label: 'Bloqués' },
          ].map(f => (
            <button
              key={f.value}
              onClick={() => setFilterRole(f.value)}
              className={`rounded-lg px-3 py-2 text-xs font-medium transition ${
                filterRole === f.value
                  ? 'bg-accent-400/20 text-accent-400'
                  : 'bg-white/5 text-muted hover:text-cream'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Grille de données */}
      {loading ? (
        <div className="glass rounded-2xl p-12 text-center">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-accent-400" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="glass rounded-2xl p-12 text-center">
          <Users className="mx-auto h-10 w-10 text-muted/30 mb-4" />
          <p className="text-muted">Aucun utilisateur trouvé.</p>
        </div>
      ) : (
        <div className="glass overflow-hidden rounded-2xl">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-xs">
              <thead className="bg-white/[0.03] text-[10px] uppercase tracking-wider">
                <tr className="border-b border-line">
                  <SortHead label="Membre" sortAs="name" className="pl-4" />
                  <SortHead label="Rôle" sortAs="role" />
                  <th className="whitespace-nowrap px-3 py-2 text-left font-semibold text-muted">Église</th>
                  <th className="whitespace-nowrap px-3 py-2 text-left font-semibold text-muted">Téléphone</th>
                  <th className="whitespace-nowrap px-3 py-2 text-left font-semibold text-muted">Demandes</th>
                  <SortHead label="Inscription" sortAs="created" />
                  <SortHead label="Dern. connexion" sortAs="last_seen" />
                  <th className="whitespace-nowrap px-3 py-2 pr-4 text-right font-semibold text-muted">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((u) => {
                  const pending = pendingDepts[u.id] || [];
                  return (
                    <tr
                      key={u.id}
                      onClick={() => (selectedUserId === u.id ? setSelectedUserId(null) : fetchUserDetail(u.id))}
                      className={`cursor-pointer border-b border-line/50 transition-colors last:border-b-0 hover:bg-white/[0.04] ${u.is_blocked ? 'opacity-60' : ''} ${selectedUserId === u.id ? 'bg-accent-400/[0.06]' : ''}`}
                    >
                      <td className="px-3 py-2 pl-4">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="relative shrink-0">
                            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-accent-400/20 text-[11px] font-bold text-accent-400">
                              {(u.full_name || u.email || '?').charAt(0).toUpperCase()}
                            </div>
                            {(u as any).is_online && (
                              <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-bg bg-green-500" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="max-w-[220px] truncate text-xs font-medium text-cream" title={u.is_blocked ? u.blocked_reason || undefined : undefined}>
                              {displayName(u)}
                            </p>
                            <p className="max-w-[220px] truncate text-[10px] text-muted">{u.email || '—'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">{getRoleBadge(u)}</td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          statusOf(u) === 'member'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-sky-500/15 text-sky-300'
                        }`}>
                          {statusOf(u) === 'seeker' ? 'Découverte' : statusOf(u) === 'visitor' ? 'Visiteur' : 'Membre'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-[11px] text-muted">{u.phone || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2">
                        {pending.length > 0 ? (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300" title={pending.map((p) => p.name).join(', ')}>
                            {pending.length} en attente
                          </span>
                        ) : (
                          <span className="text-[11px] text-muted/60">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-[11px] text-muted">
                        {new Date(u.created_at).toLocaleDateString('fr-FR')}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-[11px] text-muted">
                        {u.last_seen_at
                          ? new Date(u.last_seen_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: '2-digit' })
                          : '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 pr-4">
                        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => (selectedUserId === u.id ? setSelectedUserId(null) : fetchUserDetail(u.id))}
                            className="flex h-7 w-7 items-center justify-center rounded-md border border-line text-muted transition hover:border-accent-400/30 hover:text-accent-400"
                            title="Voir les détails"
                          >
                            {selectedUserId === u.id ? <ChevronDown className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                          {isFullAdmin && u.id !== adminProfile?.id && (
                            <button
                              onClick={() => { setChefDeptOpen(false); setRoleModal({ userId: u.id, userName: u.full_name || u.email, currentLevel: u.role_level, currentCategory: u.pastor_category, isAdmin: u.is_admin, isPrincipal: u.is_principal_pastor }); }}
                              className="flex h-7 w-7 items-center justify-center rounded-md border border-purple-500/40 text-purple-400 transition hover:bg-purple-500/10"
                              title="Assigner un rôle"
                            >
                              <Crown className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {isFullAdmin && u.id !== adminProfile?.id && (
                            <button
                              onClick={() => setBlockModal({ userId: u.id, userName: u.full_name || u.email, isBlocked: u.is_blocked })}
                              className={`flex h-7 w-7 items-center justify-center rounded-md border transition ${
                                u.is_blocked
                                  ? 'border-green-500/40 text-green-400 hover:bg-green-500/10'
                                  : 'border-red-500/40 text-red-400 hover:bg-red-500/10'
                              }`}
                              title={u.is_blocked ? 'Débloquer' : 'Bloquer'}
                            >
                              {u.is_blocked ? <ShieldCheck className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-2.5">
            <p className="text-[11px] text-muted">
              {(currentPage - 1) * perPage + 1}–{Math.min(currentPage * perPage, sorted.length)} sur {sorted.length}
            </p>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-[11px] text-muted">
                Lignes
                <select
                  value={perPage}
                  onChange={(e) => { setPerPage(Number(e.target.value)); setPage(1); }}
                  className="input-surface px-2 py-1 text-[11px]"
                >
                  {[25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  className="rounded-md border border-line px-2 py-1 text-[11px] text-muted transition hover:text-cream disabled:opacity-40"
                >
                  Précédent
                </button>
                <span className="px-1 text-[11px] text-muted">{currentPage} / {totalPages}</span>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  className="rounded-md border border-line px-2 py-1 text-[11px] text-muted transition hover:text-cream disabled:opacity-40"
                >
                  Suivant
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* User Detail Panel */}
      {selectedUserId && (
        <div className="glass rounded-2xl p-6 space-y-6 border border-accent-400/10 animate-in">
          {/* Header */}
          <div className="flex items-center justify-between">
            <h3 className="font-serif text-lg font-semibold text-cream flex items-center gap-2">
              <Activity className="h-5 w-5 text-accent-400" />
              Détails du membre
            </h3>
            <button onClick={() => setSelectedUserId(null)} className="text-muted hover:text-cream transition">
              <X className="h-5 w-5" />
            </button>
          </div>

          {detailLoading ? (
            <div className="animate-pulse space-y-3">
              {[1, 2, 3].map(i => <div key={i} className="h-16 rounded-xl bg-white/3" />)}
            </div>
          ) : (
            <>
              {detailError && (
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
                  <p className="text-xs text-amber-300">{detailError}</p>
                </div>
              )}

              {/* Status Summary */}
              {(() => {
                const u = users.find(u => u.id === selectedUserId);
                if (!u) return null;
                return (
                  <>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div className="rounded-xl bg-white/3 p-3 text-center">
                      <p className="text-[10px] uppercase tracking-wider text-muted mb-1">Statut</p>
                      <p className={`text-sm font-semibold ${u.is_blocked ? 'text-red-400' : 'text-emerald-400'}`}>
                        {u.is_blocked ? 'Bloqué' : 'Actif'}
                      </p>
                    </div>
                    <div className="rounded-xl bg-white/3 p-3 text-center">
                      <p className="text-[10px] uppercase tracking-wider text-muted mb-1">Église</p>
                      <p className={`text-sm font-semibold ${
                        statusOf(u) === 'member' ? 'text-emerald-400' : 'text-sky-300'
                      }`}>
                        {statusOf(u) === 'seeker' ? 'En découverte' : statusOf(u) === 'visitor' ? 'Visiteur' : 'Membre'}
                      </p>
                    </div>
                    <div className="rounded-xl bg-white/3 p-3 text-center">
                      <p className="text-[10px] uppercase tracking-wider text-muted mb-1">Onboarding</p>
                      <p className={`text-sm font-semibold ${u.onboarding_completed ? 'text-emerald-400' : 'text-amber-400'}`}>
                        {u.onboarding_completed ? 'Complété' : 'En cours'}
                      </p>
                    </div>
                    <div className="rounded-xl bg-white/3 p-3 text-center">
                      <p className="text-[10px] uppercase tracking-wider text-muted mb-1">Départements</p>
                      <p className="text-sm font-semibold text-cream">{userDetail.departments.length}</p>
                    </div>
                    <div className="rounded-xl bg-white/3 p-3 text-center">
                      <p className="text-[10px] uppercase tracking-wider text-muted mb-1">Inscrit le</p>
                      <p className="text-xs font-medium text-cream">{new Date(u.created_at).toLocaleDateString('fr-FR')}</p>
                    </div>
                  </div>

                  {/* Pending requests summary */}
                  <UserPendingCounts userId={selectedUserId} />
                  </>
                );
              })()}

              {/* Department Memberships */}
              <div>
                <h4 className="text-sm font-semibold text-cream mb-3 flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-accent-400" />
                  Départements ({userDetail.departments.length})
                </h4>
                {userDetail.departments.length === 0 ? (
                  <p className="text-xs text-muted">Aucun département assigné.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {userDetail.departments.map((d, i) => (
                      <div key={i} className="rounded-lg bg-white/3 p-3 flex items-center gap-3">
                        <div className="h-8 w-8 rounded-lg bg-accent-400/20 flex items-center justify-center text-accent-400">
                          <Building2 className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-cream truncate">{d.department_name}</p>
                          <div className="flex items-center gap-2 text-[10px] text-muted">
                            <span className={`rounded-full px-1.5 py-0.5 ${
                              d.role_in_dept === 'leader' ? 'bg-purple-500/20 text-purple-300' : 'bg-blue-500/20 text-blue-300'
                            }`}>
                              {d.role_in_dept === 'leader' ? 'Leader' : 'Membre'}
                            </span>
                            {d.position_name && <span>· {d.position_name}</span>}
                          </div>
                        </div>
                        {d.joined_at && (
                          <span className="text-[10px] text-muted/60 shrink-0">
                            {new Date(d.joined_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Role Requests History */}
              {userDetail.roleRequests.length > 0 && (
                <div>
                  <h4 className="text-sm font-semibold text-cream mb-3 flex items-center gap-2">
                    <Shield className="h-4 w-4 text-amber-400" />
                    Demandes de rôle ({userDetail.roleRequests.length})
                  </h4>
                  <div className="space-y-2">
                    {userDetail.roleRequests.map(r => (
                      <div key={r.id} className="rounded-lg bg-white/3 p-3 flex items-center justify-between">
                        <div>
                          <p className="text-xs font-medium text-cream">{roleLabel(r.requested_role)}</p>
                          <p className="text-[10px] text-muted">
                            {new Date(r.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </p>
                        </div>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          r.status === 'approved' || r.status === 'approuve' ? 'bg-emerald-500/20 text-emerald-400' :
                          r.status === 'rejected' || r.status === 'refuse' ? 'bg-red-500/20 text-red-400' :
                          'bg-amber-500/20 text-amber-400'
                        }`}>
                          {r.status === 'approved' || r.status === 'approuve' ? 'Approuvé'
                            : r.status === 'rejected' || r.status === 'refuse' ? 'Refusé' : 'En attente'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Department Requests — avec boutons Accepter/Refuser */}
              {userDetail.deptRequests.length > 0 && (
                <div>
                  <h4 className="text-sm font-semibold text-cream mb-3 flex items-center gap-2">
                    <UserPlus className="h-4 w-4 text-blue-400" />
                    Demandes de département ({userDetail.deptRequests.length})
                  </h4>
                  <div className="space-y-2">
                    {userDetail.deptRequests.map(r => (
                      <div key={r.id} className={`rounded-lg bg-white/3 p-3 flex flex-col sm:flex-row sm:items-center gap-2 ${r.status === 'en_attente' ? 'border border-amber-500/20' : ''}`}>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-cream">{r.department_name}</p>
                          <p className="text-[10px] text-muted">
                            {new Date(r.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {r.status === 'en_attente' ? (
                            <>
                              <button
                                onClick={() => handleDeptRequestAction(r.id, r.department_name, false)}
                                disabled={deptReqProcessing === r.id}
                                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/10 border border-red-500/20 text-[10px] font-medium text-red-400 hover:bg-red-500/20 transition disabled:opacity-50"
                              >
                                {deptReqProcessing === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <XCircle className="h-3 w-3" />}
                                Refuser
                              </button>
                              <button
                                onClick={() => handleDeptRequestAction(r.id, r.department_name, true)}
                                disabled={deptReqProcessing === r.id}
                                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-medium text-emerald-400 hover:bg-emerald-500/20 transition disabled:opacity-50"
                              >
                                {deptReqProcessing === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />}
                                Accepter
                              </button>
                            </>
                          ) : (
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              r.status === 'accepte' ? 'bg-emerald-500/20 text-emerald-400' :
                              r.status === 'refuse' ? 'bg-red-500/20 text-red-400' :
                              'bg-amber-500/20 text-amber-400'
                            }`}>
                              {r.status === 'accepte' ? 'Accepté' : r.status === 'refuse' ? 'Refusé' : r.status}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Recent Activity / Notifications */}
              <div>
                <h4 className="text-sm font-semibold text-cream mb-3 flex items-center gap-2">
                  <Clock className="h-4 w-4 text-blue-400" />
                  Activité récente ({userDetail.recentActivity.length})
                </h4>
                {userDetail.recentActivity.length === 0 ? (
                  <p className="text-xs text-muted">Aucune activité récente.</p>
                ) : (
                  <div className="space-y-1.5 max-h-60 overflow-y-auto">
                    {userDetail.recentActivity.map(a => (
                      <div key={a.id} className="rounded-lg bg-white/3 px-3 py-2 flex items-center gap-3">
                        <div className={`h-2 w-2 rounded-full shrink-0 ${a.is_read ? 'bg-muted/30' : 'bg-evangile-600'}`} />
                        <p className="text-xs text-cream/80 flex-1 truncate">{a.title}</p>
                        <span className="text-[10px] text-muted shrink-0">
                          {new Date(a.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Suppression définitive */}
              {(() => {
                const u = users.find((x) => x.id === selectedUserId);
                if (!u || !isFullAdmin || u.id === adminProfile?.id) return null;
                if (u.is_admin) {
                  return (
                    <p className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-300">
                      Retirez d'abord les droits administrateur de ce compte pour pouvoir le supprimer.
                    </p>
                  );
                }
                return (
                  <div className="rounded-xl border border-red-500/25 bg-red-500/5 p-4">
                    <p className="text-xs font-semibold text-red-300">Suppression définitive</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted">
                      Le compte, le profil, les requêtes de prière, les témoignages, les demandes et l'activité de{' '}
                      <span className="text-cream">{displayName(u)}</span> seront effacés. Cette action est irréversible.
                    </p>
                    <button
                      onClick={() => { setDeleteConfirm(''); setDeleteModal({ userId: u.id, userName: displayName(u) }); }}
                      className="mt-3 inline-flex items-center gap-2 rounded-lg border border-red-500/40 px-3 py-2 text-xs font-medium text-red-300 transition hover:bg-red-500/10"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Supprimer ce membre
                    </button>
                  </div>
                );
              })()}
            </>
          )}
        </div>
      )}
      {/* Role Assignment Modal */}
      {roleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60" onClick={() => setRoleModal(null)} />
          <div className="relative glass rounded-2xl p-6 w-full max-w-md space-y-4 border border-line max-h-[90vh] overflow-y-auto">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-purple-500/20">
                <Crown className="h-5 w-5 text-purple-400" />
              </div>
              <div>
                <h3 className="font-serif text-lg font-semibold text-cream">Assigner un rôle</h3>
                <p className="text-sm text-muted">{roleModal.userName}</p>
              </div>
            </div>

            <p className="text-xs text-muted">Rôle actuel : <span className="text-cream font-medium">{ROLE_LABELS[roleModal.currentLevel] || 'Membre'}{roleModal.currentCategory ? ` · ${PASTOR_CATEGORY_LABELS[roleModal.currentCategory as keyof typeof PASTOR_CATEGORY_LABELS] || roleModal.currentCategory}` : ''}</span></p>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-cream/70 uppercase tracking-wider mb-2">Rôles disponibles</p>

              {/* Membre */}
              <button onClick={() => assignRole(1, null, false, false)} disabled={roleSaving}
                className="w-full text-left px-4 py-3 rounded-xl border border-line hover:border-blue-500/40 hover:bg-blue-500/5 transition flex items-center gap-3 disabled:opacity-50">
                <div className="h-8 w-8 rounded-lg bg-blue-500/20 flex items-center justify-center"><Users className="h-4 w-4 text-blue-300" /></div>
                <div><p className="text-sm font-medium text-cream">Membre</p><p className="text-[10px] text-muted">Accès de base au dashboard</p></div>
              </button>

              {/* Chef de département — choix du département */}
              <button onClick={() => setChefDeptOpen((o) => !o)} disabled={roleSaving}
                className="w-full text-left px-4 py-3 rounded-xl border border-line hover:border-purple-500/40 hover:bg-purple-500/5 transition flex items-center gap-3 disabled:opacity-50">
                <div className="h-8 w-8 rounded-lg bg-purple-500/20 flex items-center justify-center"><UserCog className="h-4 w-4 text-purple-300" /></div>
                <div className="flex-1"><p className="text-sm font-medium text-cream">Chef de département</p><p className="text-[10px] text-muted">Gère un département et ses membres</p></div>
                <ChevronDown className={`h-4 w-4 text-muted transition-transform ${chefDeptOpen ? 'rotate-180' : ''}`} />
              </button>
              {chefDeptOpen && (
                <div className="ml-4 space-y-1 border-l border-line pl-3">
                  {!departmentsLoaded && <p className="px-2 py-1 text-[11px] text-muted">Chargement des départements…</p>}
                  {departmentsLoaded && departmentsError && <p className="px-2 py-1 text-[11px] text-amber-400">Départements non chargés (droits d'accès).</p>}
                  {departmentsLoaded && !departmentsError && departments.length === 0 && <p className="px-2 py-1 text-[11px] text-muted">Aucun département disponible.</p>}
                  {departments.map((d) => (
                    <button key={d.id} onClick={() => assignRole(3, null, false, false, d.id)} disabled={roleSaving}
                      className="w-full text-left px-3 py-2 rounded-lg border border-line/60 hover:border-purple-500/40 hover:bg-purple-500/5 transition disabled:opacity-50">
                      <span className="text-xs text-cream">{d.name}</span>
                      {d.leader_id === roleModal.userId && <span className="ml-2 text-[10px] font-semibold uppercase text-purple-300">chef actuel</span>}
                      {d.leader_id && d.leader_id !== roleModal.userId && <span className="ml-2 text-[10px] text-amber-300/80">remplacera le chef en place</span>}
                    </button>
                  ))}
                </div>
              )}

              {/* Secrétaire */}
              <button onClick={() => assignRole(4, 'secretaire', false, false)} disabled={roleSaving}
                className="w-full text-left px-4 py-3 rounded-xl border border-line hover:border-teal-500/40 hover:bg-teal-500/5 transition flex items-center gap-3 disabled:opacity-50">
                <div className="h-8 w-8 rounded-lg bg-teal-500/20 flex items-center justify-center"><Mail className="h-4 w-4 text-teal-300" /></div>
                <div><p className="text-sm font-medium text-cream">Secrétaire</p><p className="text-[10px] text-muted">Secrétariat : membres, demandes, communiqués, finances en lecture</p></div>
              </button>

              {/* Ancien */}
              <button onClick={() => assignRole(4, 'ancien', false, false)} disabled={roleSaving}
                className="w-full text-left px-4 py-3 rounded-xl border border-line hover:border-amber-500/40 hover:bg-amber-500/5 transition flex items-center gap-3 disabled:opacity-50">
                <div className="h-8 w-8 rounded-lg bg-amber-500/20 flex items-center justify-center"><Shield className="h-4 w-4 text-amber-300" /></div>
                <div><p className="text-sm font-medium text-cream">Ancien</p><p className="text-[10px] text-muted">Conseiller spirituel, accès pastoral</p></div>
              </button>

              {/* Diacre */}
              <button onClick={() => assignRole(4, 'diacre', false, false)} disabled={roleSaving}
                className="w-full text-left px-4 py-3 rounded-xl border border-line hover:border-amber-500/40 hover:bg-amber-500/5 transition flex items-center gap-3 disabled:opacity-50">
                <div className="h-8 w-8 rounded-lg bg-amber-500/20 flex items-center justify-center"><Shield className="h-4 w-4 text-amber-300" /></div>
                <div><p className="text-sm font-medium text-cream">Diacre</p><p className="text-[10px] text-muted">Service d'assistance et diaconie</p></div>
              </button>

              {/* Collaborateur */}
              <button onClick={() => assignRole(4, 'collaborateur', false, false)} disabled={roleSaving}
                className="w-full text-left px-4 py-3 rounded-xl border border-line hover:border-amber-500/40 hover:bg-amber-500/5 transition flex items-center gap-3 disabled:opacity-50">
                <div className="h-8 w-8 rounded-lg bg-amber-500/20 flex items-center justify-center"><Shield className="h-4 w-4 text-amber-300" /></div>
                <div><p className="text-sm font-medium text-cream">Collaborateur</p><p className="text-[10px] text-muted">Collabore avec la direction pastorale</p></div>
              </button>

              {/* Pasteur associé */}
              <button onClick={() => assignRole(4, 'assistant_pastor', false, false)} disabled={roleSaving}
                className="w-full text-left px-4 py-3 rounded-xl border border-line hover:border-yellow-500/40 hover:bg-yellow-500/5 transition flex items-center gap-3 disabled:opacity-50">
                <div className="h-8 w-8 rounded-lg bg-yellow-500/20 flex items-center justify-center"><Crown className="h-4 w-4 text-yellow-300" /></div>
                <div><p className="text-sm font-medium text-cream">Pasteur associé</p><p className="text-[10px] text-muted">Direction spirituelle complète + fonctions pastorales</p></div>
              </button>

              {/* Pasteur principal */}
              <button onClick={() => assignRole(5, null, false, true)} disabled={roleSaving}
                className="w-full text-left px-4 py-3 rounded-xl border border-line hover:border-yellow-500/40 hover:bg-yellow-500/5 transition flex items-center gap-3 disabled:opacity-50">
                <div className="h-8 w-8 rounded-lg bg-yellow-500/20 flex items-center justify-center"><Crown className="h-4 w-4 text-yellow-200" /></div>
                <div><p className="text-sm font-medium text-cream">Pasteur principal</p><p className="text-[10px] text-muted">Reste pasteur : accès pastoral complet, sans les pouvoirs d'administration</p></div>
              </button>

              {/* Admin */}
              <button onClick={() => assignRole(6, null, true, false)} disabled={roleSaving}
                className="w-full text-left px-4 py-3 rounded-xl border border-red-500/20 hover:border-red-500/40 hover:bg-red-500/5 transition flex items-center gap-3 disabled:opacity-50">
                <div className="h-8 w-8 rounded-lg bg-red-500/20 flex items-center justify-center"><ShieldCheck className="h-4 w-4 text-red-300" /></div>
                <div><p className="text-sm font-medium text-cream">Admin</p><p className="text-[10px] text-muted">Accès total : design, ajouts, suppressions, assignations de tous les rôles</p></div>
              </button>
            </div>

            <div className="flex justify-end pt-2">
              <button onClick={() => setRoleModal(null)} className="btn-ghost px-4 py-2 text-sm">Annuler</button>
            </div>
          </div>
        </div>
      )}

      {/* Block Modal */}
      {blockModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60" onClick={() => setBlockModal(null)} />
          <div className="relative glass rounded-2xl p-6 w-full max-w-md space-y-4 border border-line">
            <div className="flex items-center gap-3">
              <div className={`flex h-10 w-10 items-center justify-center rounded-full ${blockModal.isBlocked ? 'bg-green-500/20' : 'bg-red-500/20'}`}>
                {blockModal.isBlocked ? <ShieldCheck className="h-5 w-5 text-green-400" /> : <AlertTriangle className="h-5 w-5 text-red-400" />}
              </div>
              <div>
                <h3 className="font-serif text-lg font-semibold text-cream">
                  {blockModal.isBlocked ? 'Débloquer' : 'Bloquer'} l'utilisateur
                </h3>
                <p className="text-sm text-muted">{blockModal.userName}</p>
              </div>
            </div>

            {!blockModal.isBlocked && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">Raison du blocage</label>
                <textarea
                  value={blockReason}
                  onChange={e => setBlockReason(e.target.value)}
                  rows={3}
                  placeholder="Expliquez pourquoi cet utilisateur est bloqué..."
                  className="input-surface w-full px-4 py-2.5 text-sm resize-none"
                />
              </div>
            )}

            {blockModal.isBlocked && (
              <p className="text-sm text-cream/70">
                Cet utilisateur pourra à nouveau se connecter et utiliser toutes les fonctionnalités.
              </p>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <button onClick={() => setBlockModal(null)} className="btn-ghost px-4 py-2 text-sm">
                Annuler
              </button>
              <button
                onClick={toggleBlock}
                disabled={saving}
                className={`flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-xl disabled:opacity-50 ${
                  blockModal.isBlocked
                    ? 'bg-green-500/20 text-green-400 hover:bg-green-500/30'
                    : 'bg-red-500/20 text-red-400 hover:bg-red-500/30'
                }`}
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {blockModal.isBlocked ? 'Débloquer' : 'Confirmer le blocage'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Member Modal */}
      {deleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60" onClick={() => !deleting && setDeleteModal(null)} />
          <div className="relative glass w-full max-w-md space-y-4 rounded-2xl border border-red-500/25 p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-red-500/20">
                <AlertTriangle className="h-5 w-5 text-red-400" />
              </div>
              <div>
                <h3 className="font-serif text-lg font-semibold text-cream">Supprimer définitivement</h3>
                <p className="text-sm text-muted">{deleteModal.userName}</p>
              </div>
            </div>

            <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-3">
              <p className="text-xs leading-relaxed text-red-200/90">
                Le compte, le profil, les requêtes de prière, les témoignages, les demandes de département,
                les notifications et l'activité seront supprimés. Aucune restauration n'est possible.
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">
                Tapez <span className="font-semibold text-cream">SUPPRIMER</span> pour confirmer
              </label>
              <input
                value={deleteConfirm}
                onChange={(e) => setDeleteConfirm(e.target.value)}
                disabled={deleting}
                autoFocus
                placeholder="SUPPRIMER"
                className="input-surface w-full px-4 py-2.5 text-sm"
              />
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button onClick={() => setDeleteModal(null)} disabled={deleting} className="btn-ghost px-4 py-2 text-sm disabled:opacity-50">
                Annuler
              </button>
              <button
                onClick={deleteMember}
                disabled={deleting || deleteConfirm.trim().toUpperCase() !== 'SUPPRIMER'}
                className="flex items-center gap-2 rounded-xl bg-red-500/20 px-4 py-2 text-sm font-medium text-red-300 transition hover:bg-red-500/30 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                Supprimer définitivement
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}