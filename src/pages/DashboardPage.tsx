import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useDynamicTheme } from '../contexts/DynamicTheme';
import { db, supabase, lenientInsert } from '../lib/supabase';
import { formatDate } from '../lib/date';
import {
  Calendar, Bell, Heart, MapPin, Users, Clock, CheckCircle,
  MessageSquare, BookOpen, Star, ChevronRight, ChevronDown, Plus, Send, User, Shield, X, ClipboardList, Quote, Sparkles, AlertTriangle,
  Building2, MonitorPlay, Megaphone, UserCheck, Share2, Trash2, KeyRound,
} from '../lib/icons';
import { isJoinableDepartment, sortDepartmentsForMembership } from '../lib/membership';
import {
  parseVerseConfig, getDailyVerse, ensureVerseFont,
  VERSE_DAY_SETTING_KEY, type DailyVerse, type VerseDayConfig,
} from '../lib/verseDay';
import { ProtocolSection } from '../components/dashboard/ProtocolSection';
import { DepartmentSection } from '../components/dashboard/DepartmentSection';
import { MediaCenterSection } from '../components/dashboard/MediaCenterSection';
import { EvangelismDashboardSection } from '../components/dashboard/EvangelismDashboardSection';
import { SecretariatCommunications } from '../components/dashboard/SecretariatCommunications';
import { tabsForProfile, canEnterServiceSpace } from '../lib/adminAccess';
import { useEventReminders } from '../lib/hooks/useEventReminders';
import type { AdminTab, ChurchEvent, PrayerRequest as PrayerReqType, NotificationItem } from '../types';
import type { Page } from '../lib/navigation';
import { SiteHeader } from '../components/SiteHeader';
import { SiteFooter } from '../components/SiteFooter';
import { MobileNav } from '../components/MobileNav';
import { EvtReveal } from '../components/EvtReveal';

/* ═══════════════════════════════════════════════════════════════════
   Props & Types
   ═══════════════════════════════════════════════════════════════════ */

interface DashboardPageProps {
  onNavigate: (page: Page) => void;
}

/* Le mur n'affiche que les requêtes publiées par l'équipe (ou les siennes).
   Avant la migration 35, la colonne visibility n'existe pas : tout le mur
   reste visible comme avant. */
function visibleOnWall(r: PrayerReqType, userId?: string | null): boolean {
  if (r.is_confidential) return false;
  if (r.visibility === undefined) return true;
  return r.visibility === 'publique' || (!!userId && r.user_id === userId);
}

interface StatCard {
  label: string;
  value: number;
  Icon: React.FC<{ className?: string }>;
  color: string;
}

interface UserDepartment {
  id: string;
  department_name: string;
  position_name: string | null;
  accent_color: string;
  icon_name: string;
  meeting_schedule: string | null;
  role_in_dept?: string | null;
}

interface JoinableDept {
  id: string;
  name: string;
  description: string | null;
  accent_color: string | null;
  icon_name: string | null;
}

const CRENEAU_TYPE_LABELS: Record<string, string> = {
  visite: 'Visite',
  entretien: 'Entretien',
  culte: 'Culte',
  reunion: 'Réunion',
  formation: 'Formation',
  evangelisation: 'Évangélisation',
  priere: 'Prière',
  suivi: 'Suivi',
  autre: 'Autre',
};

/* ═══════════════════════════════════════════════════════════════════
   DeptMemberCount — petit composant pour afficher le nombre de membres
   ═══════════════════════════════════════════════════════════════════ */

function DeptMemberCount({ departmentId }: { departmentId: string }) {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    supabase.from('department_members')
      .select('id', { count: 'exact', head: true })
      .eq('department_id', departmentId)
      .eq('is_active', true)
      .then(({ count: c }) => setCount(c ?? 0));
  }, [departmentId]);
  if (count === null) return null;
  return (
    <div className="mt-3 flex items-center gap-2 text-xs text-muted">
      <Users className="h-3.5 w-3.5 text-emerald-400/70" />
      <span>{count} membre{count > 1 ? 's' : ''} actif{count > 1 ? 's' : ''}</span>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   Dashboard Page
   ═══════════════════════════════════════════════════════════════════ */

export function DashboardPage({ onNavigate }: DashboardPageProps) {
  const { user, profile, refreshProfile, profileLoading, isFullAdmin } = useAuth();
  const { addToast } = useToast();
  const { colorMode, toggleColorMode } = useDynamicTheme();

  // ── State ──────────────────────────────────────────────────────
  const [stats, setStats] = useState<StatCard[]>([]);
  const [events, setEvents] = useState<ChurchEvent[]>([]);
  const [prayers, setPrayers] = useState<PrayerReqType[]>([]);
  const [departments, setDepartments] = useState<UserDepartment[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [dataLoading, setDataLoading] = useState(true);

  // ── Department request state ──────────────────────────────────
  const [joinableDepts, setJoinableDepts] = useState<JoinableDept[]>([]);
  const [pendingDeptIds, setPendingDeptIds] = useState<string[]>([]);
  const [deptRequestSubmitting, setDeptRequestSubmitting] = useState(false);
  const [declareMemberSubmitting, setDeclareMemberSubmitting] = useState(false);
  const [showJoinForm, setShowJoinForm] = useState(false);
  const [showJoinCard, setShowJoinCard] = useState(false);
  const [joinDeptId, setJoinDeptId] = useState('');
  const [joinMotivation, setJoinMotivation] = useState('');
  const [incomingDeptReqs, setIncomingDeptReqs] = useState<any[]>([]);
  const [deptReqProcessing, setDeptReqProcessing] = useState<string | null>(null);

  // ── Créneaux des serviteurs ───────────────────────────────────
  const [myCreneaux, setMyCreneaux] = useState<any[]>([]);
  const [myCreneauStatus, setMyCreneauStatus] = useState<Record<string, string>>({});
  const [creneauBusy, setCreneauBusy] = useState<string | null>(null);

  // ── Role request state ────────────────────────────────────────
  const [showRoleRequest, setShowRoleRequest] = useState(false);
  const [roleRequestForm, setRoleRequestForm] = useState({ requested_role: '', motivation: '' });
  const [roleRequestSubmitting, setRoleRequestSubmitting] = useState(false);

  // ── Notification dropdown state ───────────────────────────────
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);
  const notifRef = React.useRef<HTMLDivElement>(null);

  // ── Espace Pastoral: Accordion & Form State ────────────────────
  const [openAccordion, setOpenAccordion] = useState<number | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [pastoralPrayerForm, setPastoralPrayerForm] = useState({ name: '', email: '', content: '', hideName: false, visibility: 'public' as 'public' | 'pastoral' | 'confidentiel' });
  const [pastoralPrayerSubmitting, setPastoralPrayerSubmitting] = useState(false);
  const [evalAnswers, setEvalAnswers] = useState<Record<number, number>>({});
  const [evalSubmitted, setEvalSubmitted] = useState(false);
  const [evalScore, setEvalScore] = useState(0);
  const [evalWantInterview, setEvalWantInterview] = useState(false);

  // ── My Requests state ─────────────────────────────────────────
  const [myRequests, setMyRequests] = useState<any[]>([]);
  const [myRequestsLoading, setMyRequestsLoading] = useState(false);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);
  const [pwForm, setPwForm] = useState({ next: '', confirm: '' });
  const [pwBusy, setPwBusy] = useState(false);

  // ── Eval sub-accordion state ──────────────────────────────────
  const [openEvalCat, setOpenEvalCat] = useState<string | null>(null);

  // ── Prayer form state ────────────────────────────────────────
  const [showPrayerForm, setShowPrayerForm] = useState(false);
  const [newPrayerContent, setNewPrayerContent] = useState('');
  const [newPrayerConfidential, setNewPrayerConfidential] = useState(false);
  const [newPrayerAnonymous, setNewPrayerAnonymous] = useState(false);
  const [newPrayerUrgency, setNewPrayerUrgency] = useState<'basse' | 'normale' | 'haute' | 'urgente'>('normale');
  const [prayerSubmitting, setPrayerSubmitting] = useState(false);
  const [expandedPrayer, setExpandedPrayer] = useState<string | null>(null);

  // ── Testimony state ───────────────────────────────────────────
  const [showTestimonyForm, setShowTestimonyForm] = useState(false);
  const [testimonyContent, setTestimonyContent] = useState('');
  const [testimonyCategory, setTestimonyCategory] = useState('general');
  const [testimonyAnonymous, setTestimonyAnonymous] = useState(false);
  const [testimonySubmitting, setTestimonySubmitting] = useState(false);
  const [testimonySubmitted, setTestimonySubmitted] = useState(false);
  const [publishedTestimonies, setPublishedTestimonies] = useState<any[]>([]);

  // ── Verset du jour (système automatisé, comme sur l'accueil) ─
  const [dailyVerse, setDailyVerse] = useState<DailyVerse | null>(null);
  const [verseConfig, setVerseConfig] = useState<VerseDayConfig>(() => parseVerseConfig(null));

  // ── Événements : réponses et partage ────────────────────────
  const [eventRsvps, setEventRsvps] = useState<Record<string, 'going' | 'maybe' | 'not_going'>>({});
  const [eventRsvpStats, setEventRsvpStats] = useState<Record<string, { going: number; maybe: number }>>({});
  const [rsvpBusy, setRsvpBusy] = useState<string | null>(null);
  const [shareKey, setShareKey] = useState<string | null>(null);

  // ── Event Reminders (3x/day) ────────────────────────────────
  useEventReminders();

  const userName = profile?.full_name || user?.email?.split('@')[0] || 'Membre';

  // ── Statut déclaré (visiteur / membre / en découverte) ────────
  const churchStatus = (
    profile?.church_status ??
    (user?.user_metadata?.church_status as 'member' | 'visitor' | 'seeker' | undefined) ??
    'member'
  );
  const isVisitor = churchStatus === 'visitor' || churchStatus === 'seeker';
  const roleBadge = isVisitor
    ? (churchStatus === 'seeker' ? 'En découverte' : 'Visiteur')
    : profile?.is_admin
      ? 'Administration'
      : departments.length > 0
        ? departments[0].department_name
        : 'Membre';
  const myDeptIds = new Set(departments.map((dept) => dept.id));
  const openJoinable = joinableDepts.filter((dept) => isJoinableDepartment(dept.name) && !myDeptIds.has(dept.id));
  const closedJoinable = joinableDepts.filter((dept) => !isJoinableDepartment(dept.name));

  // ── Role-based section visibility ─────────────────────────────
  const PASTOR_HIDDEN_SECTIONS = new Set([
    'protocol_report',
    'rotation_planning',
    'dress_code',
    'pipeline',
  ]);

  const LEVEL4_HIDDEN_SECTIONS = new Set([
    'protocol_report',
    'rotation_planning',
    'dress_code',
    'pipeline',
  ]);

  const shouldHideDeptSection = (dept: UserDepartment): boolean => {
    const isPrincipalPastor = profile?.is_principal_pastor === true;
    const isLevel4Plus = (profile?.role_level ?? 0) >= 4 && !profile?.is_admin;

    if (!isPrincipalPastor && !isLevel4Plus) return false;

    const hiddenSet = isPrincipalPastor ? PASTOR_HIDDEN_SECTIONS : LEVEL4_HIDDEN_SECTIONS;
    const deptName = (dept.department_name || '').toLowerCase();

    const isProtocole = deptName.includes('protocole');
    if (isProtocole) return hiddenSet.has('protocol_report');

    if (deptName.includes('rotation') || deptName.includes('planning')) return hiddenSet.has('rotation_planning');
    if (deptName.includes('vestimentaire') || deptName.includes('dress') || deptName.includes('tenue')) return hiddenSet.has('dress_code');
    if (deptName.includes('pipeline') || deptName.includes('âme') || deptName.includes('cellule') || deptName.includes('zone')) return hiddenSet.has('pipeline');

    return false;
  };

  // Le bureau pastoral suit les formulaires orateur même sans être membre du Média.
  const isPastoralStaff =
    profile?.is_principal_pastor === true ||
    !!profile?.pastor_category ||
    (profile?.role_level ?? 0) >= 4;

  // Les créneaux sont adressés aux serviteurs (chef de département et au-dessus),
  // pas à tous les membres : un simple membre ne doit pas pouvoir y répondre.
  const canServe = profile?.is_admin === true || (profile?.role_level ?? 0) >= 3;

  // ── Fetch all dashboard data ────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    const userId = user.id;
    let cancelled = false;

    async function loadDashboard() {
      setDataLoading(true);
      try {
        const now = new Date().toISOString();

        // 1. Upcoming events
        const { data: eventData } = await supabase
          .from('events')
          .select('*')
          .gte('event_date', now.split('T')[0])
          .order('event_date', { ascending: true })
          .limit(10);

        // 2. Active prayer requests (public, not answered)
        const { data: prayerData } = await supabase
          .from('prayer_requests')
          .select('*')
          .eq('is_confidential', false)
          .neq('status', 'answered')
          .order('created_at', { ascending: false })
          .limit(5);

        // 2b. Verset du jour — même source que l'accueil (Bible LSG embarquée)
        try {
          const rawVerseConfig = await db.getSetting(VERSE_DAY_SETTING_KEY).catch(() => null);
          const config = parseVerseConfig(rawVerseConfig);
          const verse = await getDailyVerse(config);
          if (!cancelled) {
            setVerseConfig(config);
            setDailyVerse(verse);
          }
        } catch {
          /* pas de verset : la carte reste masquée */
        }

        if (cancelled) return;

        // 3. Count queries for stats
        const [evtRes, prayRes, visitRes, memberRes] = await Promise.all([
          supabase
            .from('events')
            .select('id', { count: 'exact', head: true })
            .gte('event_date', now.split('T')[0]),
          supabase
            .from('prayer_requests')
            .select('id', { count: 'exact', head: true })
            .neq('status', 'answered'),
          supabase
            .from('visit_requests')
            .select('id', { count: 'exact', head: true })
            .eq('status', 'en_attente'),
          supabase
            .from('user_profiles')
            .select('id', { count: 'exact', head: true })
            .eq('onboarding_completed', true),
        ]);

        // 4. User's departments (sans jointure PostgREST — fetch séparé)
        // Cherche d'abord les membres actifs, puis aussi les inactifs pour réparation
        const { data: deptMembers, error: dmError } = await supabase
          .from('department_members')
          .select('department_id, position_id, is_active, role_in_dept')
          .eq('user_id', userId);
        if (dmError) console.error('[DASHBOARD] dept_members query error:', dmError);

        // Récupérer les infos départements et positions séparément
        let deptMap: Record<string, any> = {};
        let posMap: Record<string, any> = {};
        if (deptMembers && deptMembers.length > 0) {
          const deptIds = [...new Set(deptMembers.map((d: any) => d.department_id))];
          const posIds = [...new Set((deptMembers as any[]).map((d: any) => d.position_id).filter(Boolean))];
          const [deptsRes, posRes] = await Promise.all([
            supabase.from('departments').select('id, name, accent_color, icon_name, meeting_schedule, leader_id').in('id', deptIds),
            posIds.length > 0 ? supabase.from('positions').select('id, name').in('id', posIds) : Promise.resolve({ data: [] }),
          ]);
          deptMap = Object.fromEntries((deptsRes.data || []).map((d: any) => [d.id, d]));
          posMap = Object.fromEntries((posRes.data || []).map((p: any) => [p.id, p]));
        }

        // 5. Notifications
        const { data: notifData } = await supabase
          .from('notifications')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(8);

        if (cancelled) return;

        // 6. User's own requests (visit, prayer, department)
        loadMyRequests();

        // Filtrer uniquement les membres actifs pour l'affichage
        const activeDeptMembers = (deptMembers || []).filter((dm: any) => dm.is_active !== false);

        const userDepts: UserDepartment[] = activeDeptMembers.map((dm: any) => ({
          id: dm.department_id,
          department_name: deptMap[dm.department_id]?.name || 'Département',
          position_name: posMap[dm.position_id]?.name || null,
          accent_color: deptMap[dm.department_id]?.accent_color || 'gold',
          icon_name: deptMap[dm.department_id]?.icon_name || 'Star',
          meeting_schedule: deptMap[dm.department_id]?.meeting_schedule || null,
          /* Le chef est référencé par departments.leader_id ; le rôle « leader »
             dans department_members reste accepté en complément. */
          role_in_dept: dm.role_in_dept === 'leader' || deptMap[dm.department_id]?.leader_id === userId
            ? 'leader'
            : (dm.role_in_dept ?? null),
        }));

        setEvents((eventData || []) as ChurchEvent[]);
        setPrayers(((prayerData || []) as PrayerReqType[]).filter((r) => visibleOnWall(r, userId)));
        setDepartments(userDepts);

        // 4b. Réponses aux événements : ma réponse + compteurs agrégés.
        // La RLS ne laisse voir à un membre que sa propre ligne ; les totaux
        // (membres + invités sans compte) passent par la RPC agrégée.
        const eventIds = (eventData || []).map((e: any) => e.id);
        if (eventIds.length > 0) {
          const [mineRes, countsRes] = await Promise.all([
            supabase
              .from('event_rsvps')
              .select('event_id, status')
              .eq('user_id', userId)
              .in('event_id', eventIds),
            supabase.rpc('get_event_rsvp_counts', { p_event_ids: eventIds }),
          ]);
          if (!cancelled) {
            const mine: Record<string, 'going' | 'maybe' | 'not_going'> = {};
            for (const row of (mineRes.data || []) as any[]) {
              if (row.event_id && row.status) mine[row.event_id] = row.status;
            }
            const counts: Record<string, { going: number; maybe: number }> = {};
            if (!countsRes.error && Array.isArray(countsRes.data)) {
              for (const row of countsRes.data as any[]) {
                counts[row.event_id] = {
                  going: Number(row.going) || 0,
                  maybe: Number(row.maybe) || 0,
                };
              }
            } else {
              // Repli (RPC non déployée) : ancien comportement, exact pour le back-office.
              const { data: rsvpRows } = await supabase
                .from('event_rsvps')
                .select('event_id, status')
                .in('event_id', eventIds);
              for (const row of (rsvpRows || []) as any[]) {
                const bucket = counts[row.event_id] || { going: 0, maybe: 0 };
                if (row.status === 'going') bucket.going += 1;
                if (row.status === 'maybe') bucket.maybe += 1;
                counts[row.event_id] = bucket;
              }
            }
            setEventRsvps(mine);
            setEventRsvpStats(counts);
          }
        }

        // Départements ouverts aux inscriptions : Média d'abord, Évangélisation ensuite
        const { data: openDeptData } = await supabase
          .from('departments')
          .select('id, name, description, accent_color, icon_name')
          .eq('is_active', true)
          .order('sort_order');
        if (!cancelled && openDeptData) {
          setJoinableDepts(sortDepartmentsForMembership(openDeptData as JoinableDept[]));
        }

        // ── Auto-réparation : demandes acceptées sans department_members actif ──
        if (userDepts.length === 0) {
          try {
            const { data: acceptedReqs } = await supabase
              .from('department_requests')
              .select('id, department_id, status')
              .eq('user_id', userId)
              .in('status', ['accepte', 'accepted', 'approuve', 'approved']);

            if (acceptedReqs && acceptedReqs.length > 0) {
              for (const req of acceptedReqs) {
                // Stratégie 1: upsert
                const r1 = await supabase.from('department_members').upsert({
                  user_id: userId,
                  department_id: req.department_id,
                  role_in_dept: 'member',
                  is_active: true,
                }, { onConflict: 'user_id,department_id' });

                if (r1.error) {
                  // Stratégie 2: insert simple
                  const r2 = await supabase.from('department_members').insert({
                    user_id: userId,
                    department_id: req.department_id,
                    role_in_dept: 'member',
                    is_active: true,
                  });
                  if (r2.error) {
                    // Stratégie 3: forcer is_active = true
                    await supabase.from('department_members')
                      .update({ is_active: true })
                      .eq('user_id', userId)
                      .eq('department_id', req.department_id);
                  }
                }
              }

              // Re-fetch departments après réparation
              const { data: repairedDepts } = await supabase
                .from('department_members')
                .select('department_id, position_id, is_active, role_in_dept')
                .eq('user_id', userId);
              const activeRepaired = (repairedDepts || []).filter((dm: any) => dm.is_active !== false);
              if (activeRepaired.length > 0) {
                const rDeptIds = [...new Set(activeRepaired.map((d: any) => d.department_id))];
                const rPosIds = [...new Set(activeRepaired.map((d: any) => d.position_id).filter(Boolean))];
                const [rDeptsRes, rPosRes] = await Promise.all([
                  supabase.from('departments').select('id, name, accent_color, icon_name, meeting_schedule, leader_id').in('id', rDeptIds),
                  rPosIds.length > 0 ? supabase.from('positions').select('id, name').in('id', rPosIds) : Promise.resolve({ data: [] }),
                ]);
                const rDeptMap = Object.fromEntries((rDeptsRes.data || []).map((d: any) => [d.id, d]));
                const rPosMap = Object.fromEntries((rPosRes.data || []).map((p: any) => [p.id, p]));
                const repairedUserDepts: UserDepartment[] = activeRepaired.map((dm: any) => ({
                  id: dm.department_id,
                  department_name: rDeptMap[dm.department_id]?.name || 'Département',
                  position_name: rPosMap[dm.position_id]?.name || null,
                  accent_color: rDeptMap[dm.department_id]?.accent_color || 'gold',
                  icon_name: rDeptMap[dm.department_id]?.icon_name || 'Star',
                  meeting_schedule: rDeptMap[dm.department_id]?.meeting_schedule || null,
                  role_in_dept: dm.role_in_dept === 'leader' || rDeptMap[dm.department_id]?.leader_id === userId
                    ? 'leader'
                    : (dm.role_in_dept ?? null),
                }));
                setDepartments(repairedUserDepts);
              } else {
                console.error('[DASHBOARD] RÉPARATION ÉCHOUÉE — aucun membre actif trouvé après toutes les tentatives');

                // ── FILET DE SÉCURITÉ : utiliser directement les demandes acceptées ──
                const fbDeptIds = [...new Set(acceptedReqs.map((r: any) => r.department_id))];
                const { data: fbDepts } = await supabase
                  .from('departments')
                  .select('id, name, accent_color, icon_name, meeting_schedule, leader_id')
                  .in('id', fbDeptIds);
                if (fbDepts && fbDepts.length > 0) {
                  const fallbackDepts: UserDepartment[] = fbDepts.map((d: any) => ({
                    id: d.id,
                    department_name: d.name,
                    position_name: null,
                    accent_color: d.accent_color || 'gold',
                    icon_name: d.icon_name || 'Star',
                    meeting_schedule: d.meeting_schedule || null,
                    role_in_dept: d.leader_id === userId ? 'leader' : null,
                  }));
                  setDepartments(fallbackDepts);
                } else {
                  console.error('[DASHBOARD] Filet de sécurité échoué aussi — départements introuvables pour IDs:', fbDeptIds);
                }
              }
            } else {
            }
          } catch (repairErr) {
            console.error('[DASHBOARD] Exception pendant auto-réparation:', repairErr);
          }
        }

        setNotifications((notifData || []).map((n: any) => ({
          ...n,
          message: n.body || n.message || '',
        })) as NotificationItem[]);
        setUnreadCount((notifData || []).filter((n: any) => !n.is_read).length);

        setStats([
          {
            label: 'Prochains événements',
            value: evtRes.count ?? 0,
            Icon: Calendar,
            color: 'text-sky-300',
          },
          {
            label: 'Requêtes de prière actives',
            value: prayRes.count ?? 0,
            Icon: Heart,
            color: 'text-rose-400',
          },
          {
            label: 'Demandes de visite en attente',
            value: visitRes.count ?? 0,
            Icon: MapPin,
            color: 'text-amber-400',
          },
          {
            label: userDepts.length > 0
              ? `Membres de ${userDepts[0].department_name}`
              : 'Membres inscrits',
            value: userDepts.length > 0
              ? (await supabase
                  .from('department_members')
                  .select('id', { count: 'exact', head: true })
                  .eq('department_id', userDepts[0].id)
                  .eq('is_active', true)).count ?? 0
              : memberRes.count ?? 0,
            Icon: Users,
            color: 'text-emerald-400',
          },
        ]);
      } catch (err) {
        console.error('Dashboard data load error:', err);
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }

    loadDashboard();
    return () => {
      cancelled = true;
    };
  }, [user]);

  // ── Close notification dropdown on outside click ──────────
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setShowNotifDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  // ── Load user's own requests ─────────────────────────────────
  const loadMyRequests = async () => {
    if (!user) return;
    setMyRequestsLoading(true);
    try {
      const [visitRes, prayerRes, deptRes, testimonyRes] = await Promise.all([
        /* `requester_id` : nom de colonne réel de visit_requests côté cloud. */
        supabase.from('visit_requests').select('id, reason, status, created_at, response, responded_at').eq('requester_id', user.id).order('created_at', { ascending: false }).limit(5),
        supabase.from('prayer_requests').select('id, content, status, created_at, is_confidential, visibility').eq('user_id', user.id).order('created_at', { ascending: false }).limit(5),
        supabase.from('department_requests').select('id, department_id, status, created_at, departments(name)').eq('user_id', user.id).neq('status', 'accepte').order('created_at', { ascending: false }).limit(5),
        supabase.from('member_testimonies').select('id, content, status, created_at, is_anonymous').eq('user_id', user.id).order('created_at', { ascending: false }).limit(5),
      ]);

      const ACCEPTED_STATUSES = ['accepte', 'accepted', 'termine', 'repondu', 'answered', 'traite', 'ferme'];
      const items: any[] = [];
      (visitRes.data || []).forEach((r: any) => {
        if (!ACCEPTED_STATUSES.includes(r.status)) {
          items.push({ type: 'visit', id: r.id, label: `Visite: ${r.reason || 'Demande pastorale'}`, status: r.status, date: r.created_at, response: r.response, responded_at: r.responded_at });
        }
      });
      (prayerRes.data || []).forEach((r: any) => {
        if (!ACCEPTED_STATUSES.includes(r.status)) {
          items.push({ type: 'prayer', id: r.id, label: r.content?.slice(0, 60) + '...', status: r.status, date: r.created_at, visibility: r.visibility });
        }
      });
      (deptRes.data || []).forEach((r: any) => {
        if (!ACCEPTED_STATUSES.includes(r.status)) {
          items.push({ type: 'department', id: r.id, label: `Departement: ${r.departments?.name || 'N/A'}`, status: r.status, date: r.created_at });
        }
      });
      (testimonyRes.data || []).forEach((r: any) => {
        items.push({ type: 'testimony', id: r.id, label: `Témoignage : ${r.content?.slice(0, 55) || ''}${(r.content || '').length > 55 ? '…' : ''}`, status: r.status, date: r.created_at });
      });
      setPendingDeptIds(
        (deptRes.data || [])
          .filter((r: any) => !ACCEPTED_STATUSES.includes(r.status))
          .map((r: any) => r.department_id),
      );

      items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setMyRequests(items.slice(0, 8));
    } catch (err) {
      console.error('Load my requests error:', err);
    } finally {
      setMyRequestsLoading(false);
    }
  };

  // ── Supprimer sa propre requête / son propre témoignage ──────
  const handleDeleteMyItem = async (req: any) => {
    const isPrayer = req.type === 'prayer';
    if (!window.confirm(isPrayer
      ? 'Supprimer cette requête de prière ? Cette action est définitive.'
      : 'Supprimer ce témoignage ? Il sera aussi retiré du mur et du site. Cette action est définitive.')) return;
    setDeletingItemId(req.type + req.id);
    try {
      const { error } = await supabase
        .from(isPrayer ? 'prayer_requests' : 'member_testimonies')
        .delete()
        .eq('id', req.id);
      if (error) throw error;
      addToast(isPrayer ? 'Requête de prière supprimée.' : 'Témoignage supprimé.', 'success');
      await loadMyRequests();
      if (!isPrayer) void fetchPublishedTestimonies();
    } catch {
      addToast('Suppression impossible pour le moment.', 'error');
    } finally {
      setDeletingItemId(null);
    }
  };

  // ── Changement de mot de passe ────────────────────────────────
  const handlePasswordChange = async () => {
    if (pwForm.next.length < 6) {
      addToast('Le mot de passe doit contenir au moins 6 caractères.', 'error');
      return;
    }
    if (pwForm.next !== pwForm.confirm) {
      addToast('Les deux mots de passe ne correspondent pas.', 'error');
      return;
    }
    setPwBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pwForm.next });
      if (error) throw error;
      addToast('Mot de passe mis à jour.', 'success');
      setPwForm({ next: '', confirm: '' });
    } catch (e: any) {
      const msg = e?.message || '';
      addToast(msg.toLowerCase().includes('should be at least') || msg.toLowerCase().includes('6 characters')
        ? 'Le mot de passe doit contenir au moins 6 caractères.'
        : 'Modification impossible. Déconnectez-vous, reconnectez-vous puis réessayez.',
        'error');
    } finally {
      setPwBusy(false);
    }
  };

  // ── Prayer action ──────────────────────────────────────────────
  const handlePray = async (prayerId: string) => {
    try {
      const { error } = await supabase
        .from('prayer_requests')
        .update({
          status: 'praying',
          prayed_by: user?.id || null,
          prayed_at: new Date().toISOString(),
        })
        .eq('id', prayerId);

      if (error) throw error;
      addToast('Nous prions avec vous ! 🙏', 'success');
      // Update local state to show praying status
      setPrayers((prev) =>
        prev.map((p) =>
          p.id === prayerId
            ? { ...p, status: 'praying' as const, prayed_by: user?.id || null, prayed_at: new Date().toISOString() }
            : p,
        ),
      );
    } catch {
      addToast('Erreur lors de la mise à jour.', 'error');
    }
  };

  // ── Submit new prayer request ──────────────────────────────────
  const handleSubmitPrayer = async () => {
    if (!newPrayerContent.trim()) {
      addToast('Veuillez écrire votre requête de prière.', 'error');
      return;
    }
    setPrayerSubmitting(true);
    try {
      /* Insertion tolérante : colonnes absentes retirées automatiquement
         (urgence / expiration ajoutés par la migration 35). */
      const { error } = await lenientInsert('prayer_requests', {
        user_id: newPrayerAnonymous ? null : user?.id,
        author_name: profile?.full_name || 'Anonyme',
        content: newPrayerContent.trim(),
        is_anonymous: newPrayerAnonymous,
        is_confidential: newPrayerConfidential,
        status: 'received',
        urgency: newPrayerUrgency,
        expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      });
      if (error) throw new Error(error);
      addToast(
        newPrayerConfidential
          ? 'Votre requête a été transmise à l’équipe pastorale. 🙏'
          : 'Votre requête a été transmise. Elle apparaîtra sur le mur après validation. 🙏',
        'success',
      );
      setNewPrayerContent('');
      setNewPrayerConfidential(false);
      setNewPrayerAnonymous(false);
      setNewPrayerUrgency('normale');
      setShowPrayerForm(false);
      // Refresh prayer list
      const { data: refreshed } = await supabase
        .from('prayer_requests')
        .select('*')
        .eq('is_confidential', false)
        .neq('status', 'answered')
        .order('created_at', { ascending: false })
        .limit(10);
      if (refreshed) setPrayers((refreshed as PrayerReqType[]).filter((r) => visibleOnWall(r, user?.id)));
    } catch {
      addToast('Erreur lors de la soumission de la requête.', 'error');
    } finally {
      setPrayerSubmitting(false);
    }
  };

  // ── Submit testimony ──────────────────────────────────────
  const handleSubmitTestimony = async () => {
    if (!user || !testimonyContent.trim()) {
      addToast('Veuillez écrire votre témoignage.', 'error');
      return;
    }
    setTestimonySubmitting(true);
    try {
      const { error } = await supabase.from('member_testimonies').insert({
        user_id: user.id,
        content: testimonyContent.trim(),
        category: testimonyCategory,
        is_anonymous: testimonyAnonymous,
        status: 'pending',
      });
      if (error) throw error;
      addToast('Témoignage soumis ! Il sera publié après examen.', 'success');
      setTestimonyContent('');
      setTestimonyCategory('general');
      setTestimonyAnonymous(false);
      setTestimonySubmitted(true);
      setShowTestimonyForm(false);
      void loadMyRequests();
    } catch {
      addToast('Erreur lors de la soumission du témoignage.', 'error');
    } finally {
      setTestimonySubmitting(false);
    }
  };

  /* Mur des témoignages : les témoignages membres approuvés/publiés ET ceux
     publiés par l'équipe depuis le back-office (table testimonials). */
  const fetchPublishedTestimonies = useCallback(async () => {
    try {
      const [{ data, error }, { data: siteData }] = await Promise.all([
        supabase
          .from('member_testimonies')
          .select('id, user_id, content, category, is_anonymous, admin_comment, published_at, created_at')
          .in('status', ['approved', 'published'])
          .order('created_at', { ascending: false })
          .limit(12),
        supabase
          .from('testimonials')
          .select('id, author_name, content, category, is_anonymous, created_at')
          .eq('status', 'published')
          .eq('is_active', true)
          .order('created_at', { ascending: false })
          .limit(12),
      ]);
      if (error || !data) {
        setPublishedTestimonies([]);
        return;
      }
      const memberRows = (data as any[]).map((t) => ({ ...t, source: 'member' as const }));
      const siteRows = (siteData || []).map((t: any) => ({
        id: t.id,
        user_id: null,
        content: t.content,
        category: t.category || 'general',
        is_anonymous: t.is_anonymous || false,
        admin_comment: null,
        published_at: t.created_at,
        created_at: t.created_at,
        source: 'site' as const,
      }));
      const merged = [...memberRows, ...siteRows]
        .filter((t) => (t.source === 'site' ? !t.is_anonymous || !!t.author_name : true))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 12);
      const authorIds = [...new Set(merged.map((t) => t.user_id).filter(Boolean))];
      let authors: Record<string, any> = {};
      if (authorIds.length > 0) {
        const { data: profiles } = await supabase
          .from('user_profiles')
          .select('id, full_name, avatar_url')
          .in('id', authorIds);
        authors = Object.fromEntries((profiles || []).map((p: any) => [p.id, p]));
      }
      setPublishedTestimonies(merged.map((t) => ({
        ...t,
        author: authors[t.user_id] || (t.source === 'site' ? { full_name: t.author_name } : null),
      })));
    } catch {
      setPublishedTestimonies([]);
    }
  }, []);

  useEffect(() => { void fetchPublishedTestimonies(); }, [fetchPublishedTestimonies]);

  useEffect(() => { void ensureVerseFont(verseConfig.font); }, [verseConfig.font]);

  /* ── Événements : « J'aime » (intérêt) et « Je confirme » (présence) ──
     Le schéma ne prévoit pas de table de likes : l'intérêt est stocké
     comme statut `maybe`, la présence comme `going` dans event_rsvps. */
  const handleEventResponse = async (eventId: string, status: 'going' | 'maybe') => {
    if (!user) return;
    const current = eventRsvps[eventId];
    setRsvpBusy(eventId);
    try {
      if (current === status) {
        const { error } = await supabase
          .from('event_rsvps')
          .delete()
          .eq('user_id', user.id)
          .eq('event_id', eventId);
        if (error) throw error;
        setEventRsvps((prev) => {
          const next = { ...prev };
          delete next[eventId];
          return next;
        });
        setEventRsvpStats((prev) => {
          const bucket = { ...(prev[eventId] || { going: 0, maybe: 0 }) };
          bucket[status] = Math.max(0, bucket[status] - 1);
          return { ...prev, [eventId]: bucket };
        });
        addToast('Votre réponse a été retirée.', 'success');
      } else {
        const { error } = await supabase
          .from('event_rsvps')
          .upsert({ user_id: user.id, event_id: eventId, status }, { onConflict: 'user_id,event_id' });
        if (error) throw error;
        setEventRsvps((prev) => ({ ...prev, [eventId]: status }));
        setEventRsvpStats((prev) => {
          const bucket = { ...(prev[eventId] || { going: 0, maybe: 0 }) };
          if (current === 'going' || current === 'maybe') bucket[current] = Math.max(0, bucket[current] - 1);
          bucket[status] += 1;
          return { ...prev, [eventId]: bucket };
        });
        addToast(
          status === 'going' ? 'Participation confirmée — à bientôt !' : 'Merci, votre intérêt est noté !',
          'success',
        );
      }
    } catch {
      addToast('Impossible d’enregistrer votre réponse pour le moment.', 'error');
    } finally {
      setRsvpBusy(null);
    }
  };

  const siteLink = (hash: string) => `${window.location.origin}/#${hash}`;

  const copyToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      addToast('Lien copié dans le presse-papiers.', 'success');
    } catch {
      window.prompt('Copier le lien :', text);
    }
  };

  const shareEvent = (evt: ChurchEvent, channel: 'whatsapp' | 'facebook' | 'copy') => {
    const url = siteLink(`events/${evt.id}`);
    const dateLabel = formatDate(evt.event_date).full;
    const text = `${evt.title} — ${dateLabel}${evt.location ? ` · ${evt.location}` : ''}\n${url}`;
    setShareKey(null);
    if (channel === 'copy') return void copyToClipboard(text);
    if (channel === 'whatsapp') {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
      return;
    }
    window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`, '_blank', 'noopener');
  };

  const shareTestimony = (testimony: any, channel: 'whatsapp' | 'copy') => {
    const url = siteLink('home');
    const text = `« ${testimony.content} »\n— Témoignage partagé à l’Église Évangélique La Conquête\n${url}`;
    setShareKey(null);
    if (channel === 'copy') return void copyToClipboard(text);
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('[data-share-menu]')) setShareKey(null);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const TESTIMONY_CATEGORIES = [
    { val: 'general', label: 'Général' },
    { val: 'guerison', label: 'Guérison' },
    { val: 'finance', label: 'Finance' },
    { val: 'miracle', label: 'Miracle' },
    { val: 'salut', label: 'Salut' },
    { val: 'famille', label: 'Famille' },
    { val: 'delivrance', label: 'Délivrance' },
    { val: 'autre', label: 'Autre' },
  ];

  const testimonyCategoryLabel = (value: string) =>
    TESTIMONY_CATEGORIES.find((c) => c.val === value)?.label ?? 'Autre';

  // ── Scroll vers la carte « Devenir membre » ───────────────────
  const scrollToMembership = () => {
    document.getElementById('devenir-membre')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ── Demandes reçues par les chefs de département ──────────────
  const refreshLeaderRequests = useCallback(async () => {
    if (!user) return;
    try {
      /* Départements dirigés : references par departments.leader_id, ou rôle
         « leader » dans department_members. */
      const [{ data: ledDepts }, { data: leads }] = await Promise.all([
        supabase.from('departments').select('id, name').eq('leader_id', user.id),
        supabase
          .from('department_members')
          .select('department_id, departments(name)')
          .eq('user_id', user.id)
          .eq('role_in_dept', 'leader'),
      ]);

      const nameMap: Record<string, string> = {};
      for (const d of (ledDepts || []) as { id: string; name: string | null }[]) {
        nameMap[d.id] = d.name || 'Département';
      }
      for (const l of (leads || []) as any[]) {
        if (l.department_id && !nameMap[l.department_id]) {
          nameMap[l.department_id] = l.departments?.name || 'Département';
        }
      }
      const ids = Object.keys(nameMap);
      if (ids.length === 0) { setIncomingDeptReqs([]); return; }

      const { data: reqs } = await supabase
        .from('department_requests')
        .select('id, user_id, department_id, message, status, created_at')
        .in('department_id', ids)
        .eq('status', 'en_attente')
        .order('created_at', { ascending: true });

      const list = (reqs || []) as any[];
      if (list.length === 0) { setIncomingDeptReqs([]); return; }

      const requesterIds = [...new Set(list.map((r) => r.user_id))];
      const { data: profs } = await supabase
        .from('user_profiles')
        .select('id, full_name, phone, email')
        .in('id', requesterIds);

      const profMap = Object.fromEntries((profs || []).map((p: any) => [p.id, p]));

      setIncomingDeptReqs(list.map((r) => ({
        ...r,
        requester: profMap[r.user_id] || null,
        department_name: nameMap[r.department_id] || 'Département',
      })));
    } catch {
      /* silencieux : section réservée aux chefs */
    }
  }, [user]);

  useEffect(() => { refreshLeaderRequests(); }, [refreshLeaderRequests]);

  // ── Créneaux : chargement et réponse du serviteur ────────────
  const deptKey = departments.map((d) => d.id).sort().join(',');

  const loadMyCreneaux = useCallback(async () => {
    if (!user || isVisitor || !canServe) { setMyCreneaux([]); return; }
    const today = new Date().toISOString().slice(0, 10);
    const { data: rows } = await supabase
      .from('creneaux')
      .select('*')
      .gte('date', today)
      .neq('status', 'annule')
      .order('date')
      .order('start_time');
    const myDeptIds = new Set(deptKey ? deptKey.split(',') : []);
    const visible = ((rows || []) as any[]).filter(
      (c) => !c.target_department_id || myDeptIds.has(c.target_department_id),
    );
    setMyCreneaux(visible);

    const { data: responses } = await supabase
      .from('creneau_responses')
      .select('creneau_id, status')
      .eq('responder_id', user.id);
    const map: Record<string, string> = {};
    ((responses || []) as any[]).forEach((r) => { map[r.creneau_id] = r.status; });
    setMyCreneauStatus(map);
  }, [user, isVisitor, canServe, deptKey]);

  useEffect(() => { loadMyCreneaux(); }, [loadMyCreneaux]);

  const handleCreneauResponse = async (creneauId: string, status: 'accepte' | 'refuse' | 'termine') => {
    if (!user) return;
    setCreneauBusy(creneauId);
    try {
      const { error } = await supabase.from('creneau_responses').upsert({
        creneau_id: creneauId,
        responder_id: user.id,
        responder_name: profile?.full_name || profile?.email || null,
        status,
        notes: '',
        responded_at: new Date().toISOString(),
        completed_at: status === 'termine' ? new Date().toISOString() : null,
      }, { onConflict: 'creneau_id,responder_id' });
      if (error) throw error;
      setMyCreneauStatus((prev) => ({ ...prev, [creneauId]: status }));
      addToast(
        status === 'accepte' ? 'Créneau accepté.' : status === 'refuse' ? 'Créneau décliné.' : 'Créneau marqué comme exécuté.',
        'success',
      );
    } catch (err: any) {
      addToast(err?.message || 'Impossible d’enregistrer votre réponse.', 'error');
    } finally {
      setCreneauBusy(null);
    }
  };

  const handleIncomingDeptRequest = async (req: any, approve: boolean) => {
    if (!user) return;
    setDeptReqProcessing(req.id);
    try {
      const { error } = await supabase
        .from('department_requests')
        .update({
          status: approve ? 'accepte' : 'refuse',
          responded_by: user.id,
          responded_at: new Date().toISOString(),
          response: approve ? 'Acceptée par le chef de département.' : 'Refusée par le chef de département.',
        })
        .eq('id', req.id);
      if (error) throw error;

      if (approve) {
        const { data: existing } = await supabase
          .from('department_members')
          .select('id')
          .eq('user_id', req.user_id)
          .eq('department_id', req.department_id)
          .maybeSingle();

        if (existing?.id) {
          await supabase.from('department_members')
            .update({ role_in_dept: 'member', is_active: true })
            .eq('id', existing.id);
        } else {
          await supabase.from('department_members').insert({
            user_id: req.user_id,
            department_id: req.department_id,
            role_in_dept: 'member',
            is_active: true,
          });
        }
      }

      await supabase.rpc('create_notification', {
        p_user_id: req.user_id,
        p_type: 'general',
        p_title: approve ? 'Demande de département acceptée' : 'Demande de département refusée',
        p_body: approve
          ? `Bienvenue dans le département « ${req.department_name} » !`
          : `Votre demande pour « ${req.department_name} » n'a pas été retenue.`,
        p_link: '#dashboard',
        p_ref_table: 'department_requests',
      });

      addToast(
        approve ? `Membre ajouté à « ${req.department_name} ».` : 'Demande refusée.',
        approve ? 'success' : 'info',
      );
      refreshLeaderRequests();
    } catch (err: any) {
      addToast(err?.message || 'Erreur lors du traitement de la demande.', 'error');
    } finally {
      setDeptReqProcessing(null);
    }
  };

  // ── Submit department join request ─────────────────────────────
  const handleRequestDept = async (deptId: string, deptName: string, motivation: string) => {
    const message = motivation.trim();
    if (message.length < 10) {
      addToast('Décrivez votre motivation en 10 caractères minimum.', 'error');
      return;
    }
    setDeptRequestSubmitting(true);
    try {
      const { data: existing } = await supabase
        .from('department_requests')
        .select('id')
        .eq('user_id', user?.id)
        .eq('department_id', deptId)
        .maybeSingle();

      const payload = {
        status: 'en_attente',
        message,
        responded_by: null,
        responded_at: null,
        response: null,
      };

      if (existing?.id) {
        const { error } = await supabase.from('department_requests').update(payload).eq('id', existing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('department_requests').insert({
          user_id: user?.id,
          department_id: deptId,
          ...payload,
        });
        if (error) throw error;
      }

      // Notifier les chefs du département + admins
      try {
        /* Chef du département : departments.leader_id, ou rôle « leader »
           dans department_members. */
        const [{ data: leaders }, { data: deptRow }] = await Promise.all([
          supabase
            .from('department_members')
            .select('user_id')
            .eq('department_id', deptId)
            .eq('role_in_dept', 'leader')
            .eq('is_active', true),
          supabase
            .from('departments')
            .select('leader_id')
            .eq('id', deptId)
            .maybeSingle(),
        ]);

        const { data: admins } = await supabase
          .from('user_profiles')
          .select('id')
          .eq('is_admin', true)
          .limit(10);

        const notifyIds = [
          ...(leaders || []).map(l => l.user_id),
          (deptRow as { leader_id: string | null } | null)?.leader_id,
          ...(admins || []).map(a => a.id),
        ].filter((id): id is string => !!id && id !== user?.id);

        if (notifyIds.length > 0) {
          const requesterName = profile?.full_name || user?.email;
          // Les inserts directs sont bloqués par la RLS : on passe par la RPC SECURITY DEFINER
          await Promise.all(notifyIds.map(uid => supabase.rpc('create_notification', {
            p_user_id: uid,
            p_type: 'general',
            p_title: `Nouvelle demande : ${deptName}`,
            p_body: `${requesterName} souhaite rejoindre "${deptName}". Motivation : « ${message.slice(0, 120)}${message.length > 120 ? '…' : ''} »`,
            p_link: '#dashboard',
            p_ref_table: 'department_requests',
          })));
        }
      } catch { /* silent — notification is best-effort */ }

      setPendingDeptIds((prev) => (prev.includes(deptId) ? prev : [...prev, deptId]));
      setShowJoinForm(false);
      setJoinDeptId('');
      setJoinMotivation('');
      addToast('Votre demande a été envoyée au chef du département.', 'success');
    } catch {
      addToast('Erreur lors de l\'envoi de la demande.', 'error');
    } finally {
      setDeptRequestSubmitting(false);
    }
  };

  // ── Déclaration de membre de l'église ─────────────────────────
  const handleDeclareMember = async () => {
    if (!user) return;
    setDeclareMemberSubmitting(true);
    try {
      const { error } = await supabase
        .from('user_profiles')
        .update({ church_status: 'member' })
        .eq('id', user.id);
      if (error) throw error;
      await refreshProfile();
      addToast('Bienvenue parmi les membres de La Conquête !', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Impossible de mettre à jour votre statut.', 'error');
    } finally {
      setDeclareMemberSubmitting(false);
    }
  };

  // ── Role request submission ─────────────────────────────────────
  const handleRoleRequestSubmit = async () => {
    if (!user || !roleRequestForm.requested_role) return;
    setRoleRequestSubmitting(true);
    try {
      const { error } = await supabase.from('role_requests').insert({
        user_id: user.id,
        requested_role: roleRequestForm.requested_role,
        motivation: roleRequestForm.motivation || null,
      });
      if (error) throw error;
      addToast('Votre demande de rôle a été envoyée à l\'administrateur.', 'success');
      setShowRoleRequest(false);
      setRoleRequestForm({ requested_role: '', motivation: '' });
    } catch (err: any) {
      addToast(err.message || 'Erreur lors de l\'envoi de la demande.', 'error');
    } finally {
      setRoleRequestSubmitting(false);
    }
  };

  // ── Pre-fill pastoral forms from profile ──────────────────────
  useEffect(() => {
    if (profile) {
      setPastoralPrayerForm((f: any) => ({ ...f, name: profile.full_name || '', email: profile.email || user?.email || '' }));
    }
  }, [profile, user]);

  /* Formulaire de visite : momentanément indisponible (le formulaire est
     remplacé par un avis dans l'accordéon Espace pastoral). */

  // ── Pastoral prayer form submission ───────────────────────────
  const handlePastoralPrayerSubmit = async () => {
    if (!pastoralPrayerForm.content.trim()) { addToast('Veuillez décrire votre intention de prière.', 'error'); return; }
    setPastoralPrayerSubmitting(true);
    try {
      const isAnon = pastoralPrayerForm.hideName;
      /* Valeur « public » du formulaire → « publique » en base (migration 35). */
      const visibility = pastoralPrayerForm.visibility === 'public' ? 'publique' : pastoralPrayerForm.visibility;
      const { error } = await lenientInsert('prayer_requests', {
        user_id: isAnon ? null : user?.id,
        author_name: isAnon ? 'Anonyme' : (pastoralPrayerForm.name || user?.email || 'Membre'),
        content: pastoralPrayerForm.content, is_anonymous: isAnon,
        is_confidential: pastoralPrayerForm.visibility === 'confidentiel', status: 'received', visibility,
      });
      if (error) throw new Error(error);
      addToast('Votre requête de prière a été envoyée ! 🙏', 'success');
      setPastoralPrayerForm({ name: profile?.full_name || '', email: profile?.email || user?.email || '', content: '', hideName: false, visibility: 'public' });
      setOpenAccordion(null);
      void loadMyRequests();
    } catch (err: any) {
      addToast(err?.message || 'Erreur lors de la soumission.', 'error');
    } finally { setPastoralPrayerSubmitting(false); }
  };

  // ── Self-evaluation data & scoring ────────────────────────────
  const EVAL_QUESTIONS = [
    { id: 1, cat: 'Intimité avec Dieu', q: 'Lecture de la Parole — À quelle fréquence lisez-vous la Bible ?', opts: ['Chaque jour', 'Plusieurs fois/semaine', 'Rarement', 'Jamais'] },
    { id: 2, cat: 'Intimité avec Dieu', q: 'Méditation — Prenez-vous le temps de méditer ?', opts: ['Toujours', 'Souvent', 'Parfois', 'Rarement'] },
    { id: 3, cat: 'Intimité avec Dieu', q: 'Vie de prière — Comment évalueriez-vous votre temps de prière ?', opts: ['Excellente', 'Stable', 'À améliorer', 'Très difficile'] },
    { id: 4, cat: 'Intimité avec Dieu', q: 'Écoute spirituelle — Discernez-vous la voix de Dieu ?', opts: ['Clairement', 'Parfois', "J'ai du mal"] },
    { id: 5, cat: 'Vie Communautaire', q: 'Assiduité aux cultes — À quelle fréquence ?', opts: ['Chaque dimanche', '2-3 fois/mois', 'Occasionnellement'] },
    { id: 6, cat: 'Vie Communautaire', q: "Groupes restreints — Faites-vous partie d'une cellule/groupe ?", opts: ['Oui activement', 'Oui mais je rate souvent', 'Non mais je voudrais', 'Non pas intéressé'] },
    { id: 7, cat: 'Vie Communautaire', q: "Relations fraternelles — Encouragez-vous d'autres frères ?", opts: ['Régulièrement', 'De temps en temps', 'Rarement'] },
    { id: 8, cat: 'Service et Mission', q: "Service à l'église — Impliqué dans un département ?", opts: ['Oui activement', 'Non mais je cherche', 'Non manque de temps'] },
    { id: 9, cat: 'Service et Mission', q: 'Générosité — Soutenez-vous par dîmes/offrandes ?', opts: ['Oui avec joie', 'Parfois selon moyens', "J'ai du mal"] },
    { id: 10, cat: 'Service et Mission', q: 'Évangélisation — Parlez-vous de Jésus autour de vous ?', opts: ['Dès que possible', 'Parfois', 'Rarement'] },
    { id: 11, cat: 'Transformation du Caractère', q: 'Gestion des émotions — Face aux conflits ?', opts: ['Pardonne et paix', 'Essaie de calmer', 'Rancœur'] },
    { id: 12, cat: 'Transformation du Caractère', q: 'Victoire sur le péché — Progression ?', opts: ['Réelle délivrance', 'Combat intense', 'Stagnation/recul'] },
  ];
  const getScoreForOption = (qId: number, optIdx: number): number => { if (qId === 11 && optIdx === 2) return 0; return Math.max(0, 3 - optIdx); };

  const handleEvalSubmit = async () => {
    if (Object.keys(evalAnswers).length < EVAL_QUESTIONS.length) {
      addToast(`Veuillez répondre à toutes les questions (${Object.keys(evalAnswers).length}/${EVAL_QUESTIONS.length}).`, 'error'); return;
    }
    let score = 0;
    EVAL_QUESTIONS.forEach((q) => { score += getScoreForOption(q.id, evalAnswers[q.id]); });
    setEvalScore(score); setEvalSubmitted(true);
    try { await supabase.from('spiritual_evaluations').insert({ user_id: user?.id, user_name: profile?.full_name || null, period: new Date().toISOString().slice(0, 7), overall_score: score, want_interview: evalWantInterview, answers: evalAnswers }); } catch { /* table may not exist */ }
  };
  const resetEval = () => { setEvalAnswers({}); setEvalSubmitted(false); setEvalScore(0); setEvalWantInterview(false); };

  // ── Guard: not logged in ───────────────────────────────────────
  if (!user) {
    return (
      <div className="min-h-screen bg-bg text-cream font-sans mobile-bottom-pad">
        <SiteHeader onNavigate={onNavigate} activePage="dashboard" />
        <div className="flex min-h-[80vh] items-center justify-center px-margin-mobile md:px-margin-desktop">
          <div className="glass-card max-w-md p-10 text-center">
            <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-accent-400/10">
              <Shield className="h-10 w-10 text-accent-400" />
            </div>
            <h2 className="text-headline-lg font-display gold-text mb-3">
              Espace Membre
            </h2>
            <p className="text-body-lg text-muted mb-8">
              Connectez-vous pour accéder à votre tableau de bord personnel et suivre la vie de l'église.
            </p>
            <button onClick={() => onNavigate('connexion')} className="btn-gold px-8 py-3">
              Se connecter
            </button>
          </div>
        </div>
        <div className="footer-spacer" />
      <SiteFooter onNavigate={onNavigate} theme={colorMode} onToggleTheme={toggleColorMode} />
        <MobileNav onNavigate={onNavigate} active="dashboard" />
      </div>
    );
  }

  // ── Profil encore en cours de chargement ───────────────────────
  if (profileLoading && !profile) {
    return (
      <div className="min-h-screen bg-bg text-cream font-sans mobile-bottom-pad">
        <SiteHeader onNavigate={onNavigate} activePage="dashboard" />
        <div className="flex min-h-[80vh] items-center justify-center">
          <div className="keep-radius h-8 w-8 animate-spin rounded-full border-2 border-accent-400/30 border-t-accent-500" />
        </div>
      </div>
    );
  }

  // ── Les visiteurs n'ont pas de tableau de bord ─────────────────
  if (isVisitor) {
    return (
      <div className="min-h-screen bg-bg text-cream font-sans mobile-bottom-pad">
        <SiteHeader onNavigate={onNavigate} activePage="dashboard" />
        <div className="flex min-h-[80vh] items-center justify-center px-margin-mobile md:px-margin-desktop">
          <div className="glass-card max-w-lg p-8 text-center sm:p-10">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full border border-sky-400/20 bg-sky-400/10">
              <Sparkles className="h-8 w-8 text-sky-300" />
            </div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-sky-300">
              Espace visiteur
            </p>
            <h2 className="mt-2 text-headline-lg font-display gold-text">
              Bienvenue à La Conquête
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              Votre compte est enregistré comme visiteur. Le tableau de bord est réservé aux membres.
              Pour le consulter et demander à rejoindre Média &amp; Communication ou Évangélisation,
              déclarez-vous membre.
            </p>
            <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
              <button
                onClick={handleDeclareMember}
                disabled={declareMemberSubmitting}
                className="btn-gold px-6 py-3 text-sm disabled:cursor-not-allowed disabled:opacity-50"
              >
                {declareMemberSubmitting ? 'Enregistrement…' : 'Devenir membre'}
              </button>
              <button onClick={() => onNavigate('contact')} className="btn-ghost px-6 py-3 text-sm">
                Contacter l'église
              </button>
            </div>
            <button
              onClick={() => onNavigate('home')}
              className="mt-5 text-xs text-muted transition-colors hover:text-accent-400"
            >
              Retour au site
            </button>
          </div>
        </div>
        <div className="footer-spacer" />
        <SiteFooter onNavigate={onNavigate} theme={colorMode} onToggleTheme={toggleColorMode} />
        <MobileNav onNavigate={onNavigate} active="dashboard" />
      </div>
    );
  }

  /* ════════════════════════════════════════════════════════════════
     RENDER
     ════════════════════════════════════════════════════════════════ */

  return (
    <div className="min-h-screen bg-bg text-cream font-sans mobile-bottom-pad">
      <SiteHeader onNavigate={onNavigate} activePage="dashboard" />

      <main className="pt-16">
        {/* ── Subtle radial background ─────────────────────────────── */}
        <div className="relative overflow-hidden">
          <div className="absolute inset-0 bg-radial-primary opacity-30 pointer-events-none" />
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[400px] bg-sky-100/5 rounded-full blur-3xl pointer-events-none" />

          <div className="relative mx-auto max-w-8xl px-margin-mobile md:px-margin-desktop py-xl">
            {/* ═══════════════════════════════════════════════════════
               1. WELCOME HEADER
               ═══════════════════════════════════════════════════════ */}
            {/* z-30 : l'animation crée un contexte d'empilement, il faut
                passer devant les sections suivantes pour le panneau notifs. */}
            <EvtReveal className="relative z-30">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between mb-10">
                <div className="flex items-center gap-4">
                  <div className="relative flex h-14 w-14 items-center justify-center rounded-full bg-accent-400/15 ring-2 ring-accent-500/30">
                    {profile?.avatar_url ? (
                      <img
                        src={profile.avatar_url}
                        alt={userName}
                        className="h-12 w-12 rounded-full object-cover"
                      />
                    ) : (
                      <User className="h-6 w-6 text-accent-400" />
                    )}
                    <span className="absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full bg-emerald-500 ring-2 ring-bg" />
                  </div>
                  <div>
                    <p className="text-label-lg text-muted font-sans uppercase tracking-wider">
                      Bienvenue,
                    </p>
                    <h1 className="text-headline-lg lg:text-headline-xl dash-name !font-black text-cream">
                      {userName}
                    </h1>
                    <span
                      className={`mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider ${
                        isVisitor
                          ? 'border-sky-400/25 bg-sky-400/10 text-sky-300'
                          : 'border-accent-400/25 bg-accent-400/10 text-accent-400'
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${isVisitor ? 'bg-sky-300' : 'bg-accent-400'}`} />
                      {roleBadge}
                    </span>
                  </div>
                </div>

                <div className="relative" ref={notifRef}>
                  <button
                    onClick={() => setShowNotifDropdown(p => !p)}
                    className="relative flex items-center gap-2.5 rounded-xl glass px-4 py-3 text-sm font-medium text-cream transition-all duration-200 hover:border-accent-400/30 hover:bg-white/5"
                  >
                    <Bell className="h-5 w-5 text-accent-400" />
                    <span className="hidden sm:inline">Notifications</span>
                    {unreadCount > 0 && (
                      <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-evangile-600 px-1.5 text-[11px] font-bold text-white">
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    )}
                  </button>

                  {/* ── Notification Dropdown ── */}
                  {showNotifDropdown && (
                    <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 glass-card rounded-2xl border border-line shadow-2xl shadow-black/40 z-50 overflow-hidden">
                      <div className="flex items-center justify-between px-4 py-3 border-b border-line/50">
                        <span className="text-sm font-semibold text-cream">Notifications</span>
                        {unreadCount > 0 && (
                          <button
                            onClick={async () => {
                              await supabase.from('notifications').update({ is_read: true }).eq('user_id', user?.id).is('is_read', false);
                              setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
                              setUnreadCount(0);
                            }}
                            className="text-[11px] text-accent-400 hover:text-accent-300 transition"
                          >
                            Tout marquer lu
                          </button>
                        )}
                      </div>
                      <div className="max-h-80 overflow-y-auto custom-scrollbar">
                        {!dataLoading && notifications.length === 0 ? (
                          <div className="px-4 py-8 text-center">
                            <Bell className="w-6 h-6 mx-auto mb-2 text-muted/40" />
                            <p className="text-xs text-muted">Aucune notification</p>
                          </div>
                        ) : (
                          notifications.slice(0, 10).map((notif, idx) => {
                            const notifIcon = notif.type === 'prayer' ? Heart
                              : notif.type === 'visit' ? MapPin
                              : (notif.type as string) === 'dept_approved' || (notif.type as string) === 'dept_rejected' ? CheckCircle
                              : notif.type === 'alert' ? AlertTriangle
                              : MessageSquare;
                            const NIcon = notifIcon;
                            return (
                              <div
                                key={notif.id || idx}
                                className={`flex items-start gap-3 px-4 py-3 hover:bg-white/[0.03] transition-colors border-b border-line/20 last:border-0 ${!notif.is_read ? 'bg-evangile-600/[0.03]' : ''}`}
                              >
                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/5 mt-0.5">
                                  <NIcon className="h-3.5 w-3.5 text-muted" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="text-xs font-medium text-cream truncate">{notif.title}</p>
                                  {notif.message && (
                                    <p className="text-[11px] text-muted truncate mt-0.5">{notif.message}</p>
                                  )}
                                  <p className="text-[10px] text-muted/60 mt-1">
                                    {new Date(notif.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}
                                  </p>
                                </div>
                                {!notif.is_read && (
                                  <div className="w-2 h-2 rounded-full bg-evangile-600 shrink-0 mt-2" />
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </EvtReveal>

            {/* ═══════════════════════════════════════════════════════
               1a. PARCOURS VISITEUR
               ═══════════════════════════════════════════════════════ */}
            {!dataLoading && isVisitor && (
              <EvtReveal>
                <section className="mb-10 overflow-hidden rounded-2xl border border-sky-400/15 bg-gradient-to-br from-sky-400/[0.06] via-bg to-bg p-6 sm:p-8">
                  <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
                    <div className="max-w-2xl">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/25 bg-sky-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                        <Sparkles className="h-3.5 w-3.5" />
                        Parcours visiteur
                      </span>
                      <h2 className="mt-4 text-headline-md dash-title !font-extrabold text-cream">
                        Vous êtes le bienvenu à La Conquête
                      </h2>
                      <p className="mt-2 text-sm leading-relaxed text-muted">
                        Un visiteur peut participer librement à la vie de l'église. Pour devenir membre
                        et rejoindre un département, il suffit de le déclarer.
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col gap-2 sm:flex-row lg:flex-col">
                      <button onClick={scrollToMembership} className="btn-gold px-5 py-3 text-sm">
                        Devenir membre de l'église
                      </button>
                      <button onClick={() => onNavigate('events')} className="btn-ghost px-5 py-3 text-sm">
                        Voir les activités
                      </button>
                    </div>
                  </div>
                  <div className="mt-6 grid gap-3 sm:grid-cols-3">
                    {[
                      { step: '01', title: 'Participer', text: 'Cultes, prière et activités de l’église.' },
                      { step: '02', title: 'Se déclarer membre', text: 'Remplir le formulaire et dire « Je suis membre ».' },
                      { step: '03', title: 'Rejoindre un département', text: 'Média & Communication, puis Évangélisation.' },
                    ].map((item) => (
                      <div key={item.step} className="rounded-xl border border-line/50 bg-white/[0.02] p-4">
                        <span className="text-xs font-bold tracking-wider text-sky-300/70">{item.step}</span>
                        <p className="mt-1 text-sm font-semibold text-cream">{item.title}</p>
                        <p className="mt-1 text-xs leading-relaxed text-muted">{item.text}</p>
                      </div>
                    ))}
                  </div>
                </section>
              </EvtReveal>
            )}

            {/* ═══════════════════════════════════════════════════════
               1b. HERO — DAILY BIBLE VERSE
               ═══════════════════════════════════════════════════════ */}
            <EvtReveal>
              <div className="mb-10 relative overflow-hidden rounded-2xl bg-gradient-to-br from-accent-600/10 via-bg to-amber-400/5 border border-accent-400/10">
                {/* Subtle pattern overlay */}
                <div className="absolute inset-0 opacity-[0.03] pointer-events-none" style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, currentColor 1px, transparent 0)', backgroundSize: '24px 24px' }} />

                <div className="relative flex flex-col items-center justify-center px-6 py-7 sm:py-9 text-center">
                  <p className="section-eyebrow mb-3">Verset du jour</p>
                  {dailyVerse ? (
                    <>
                      <p
                        className="max-w-2xl text-base italic leading-relaxed text-cream/90 sm:text-lg"
                        style={{ fontFamily: `"${verseConfig.font}", Georgia, "Times New Roman", serif` }}
                      >
                        « {dailyVerse.text} »
                      </p>
                      <p
                        className="mt-3 text-xs font-semibold tracking-[0.16em] uppercase sm:text-sm"
                        style={{ color: verseConfig.accent_color }}
                      >
                        {dailyVerse.reference ? `— ${dailyVerse.reference}` : ''}
                      </p>
                      {dailyVerse.note && (
                        <p className="mt-2 max-w-xl text-[11px] italic text-muted">{dailyVerse.note}</p>
                      )}
                      {verseConfig.signature && (
                        <p className="mt-2 text-[11px] text-muted">{verseConfig.signature}</p>
                      )}
                    </>
                  ) : (
                    <p className="text-sm text-muted">Le verset du jour arrive…</p>
                  )}
                </div>
              </div>
            </EvtReveal>

            {/* ═══════════════════════════════════════════════════════
               1b. COMMUNIQUÉS DU SECRÉTARIAT
               ═══════════════════════════════════════════════════════ */}
            {!isVisitor && <SecretariatCommunications />}

            {/* Outils de service : le rôle garde son panneau personnel de membre. */}
            {!isVisitor && !isFullAdmin && canEnterServiceSpace(profile) && (() => {
              const ledDepts = departments
                .filter((d) => d.role_in_dept === 'leader')
                .map((d) => ({ name: d.department_name }));
              const allowed = tabsForProfile(profile, ledDepts);
              const toolDefs: { tab: AdminTab; label: string; Icon: typeof Users }[] = [
                { tab: 'my_space', label: 'Mon espace', Icon: Shield },
                { tab: 'departments', label: 'Départements', Icon: Building2 },
                { tab: 'creneaux', label: 'Créneaux', Icon: Clock },
                { tab: 'assignments', label: 'Affectations', Icon: UserCheck },
                { tab: 'media_communication', label: 'Planification culte', Icon: MonitorPlay },
                { tab: 'communiques', label: 'Communiqués', Icon: Megaphone },
                { tab: 'protocol', label: 'Protocole', Icon: UserCheck },
                { tab: 'evangelism', label: 'Évangélisation', Icon: Heart },
              ];
              const tools = toolDefs.filter((tool) => allowed.has(tool.tab));
              if (tools.length === 0) return null;
              return (
                <EvtReveal delay={1}>
                  <section className="mb-10">
                    <div className="glass rounded-2xl p-5">
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-cream">Mes outils de service</p>
                          <p className="text-[11px] text-muted">Gérer la vie de l’église depuis votre espace</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => { sessionStorage.setItem('lc_bo_tab', 'my_space'); onNavigate('admin'); }}
                          className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-[11px] font-semibold text-cream transition-smooth hover:border-accent-400/50"
                        >
                          Ouvrir mon espace <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                        {tools.map(({ tab, label, Icon }) => (
                          <button
                            key={tab}
                            type="button"
                            onClick={() => { sessionStorage.setItem('lc_bo_tab', tab); onNavigate('admin'); }}
                            className="flex flex-col items-center gap-2 rounded-xl border border-line/70 bg-white/[0.02] px-3 py-3 text-center transition-smooth hover:border-accent-400/40 hover:bg-white/[0.05]"
                          >
                            <Icon className="h-4 w-4 text-accent-400" />
                            <span className="text-[11px] font-medium text-cream">{label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </section>
                </EvtReveal>
              );
            })()}

            {/* ═══════════════════════════════════════════════════════
               1c. DÉPARTEMENT-SPECIFIC SECTIONS (reordered: Mon dept > Media > autres)
               ═══════════════════════════════════════════════════════ */}
            {!isVisitor && !dataLoading && (() => {
              const renderedSpecial = new Set<string>();
              const deptSections: { dept: typeof departments[0]; isProtocole: boolean; isMediaPlanif: boolean; isEvangelism: boolean; isGeneric: boolean; specialKey: string | null }[] = [];

              for (const dept of departments) {
                if (shouldHideDeptSection(dept)) continue;
                const deptName = (dept.department_name || '').toLowerCase();
                const isProtocole = deptName.includes('protocole');
                const isMediaPlanif = deptName.includes('média') ||
                  deptName.includes('media') ||
                  deptName.includes('presse') ||
                  deptName.includes('communication') ||
                  deptName.includes('planification');
                const isEvangelism = deptName.includes('evangelis') ||
                  deptName.includes('évangélis');
                const specialKey = isProtocole ? 'protocole' : isMediaPlanif ? 'media_planif' : isEvangelism ? 'evangelism' : null;
                if (specialKey && renderedSpecial.has(specialKey)) continue;
                if (specialKey) renderedSpecial.add(specialKey);
                deptSections.push({ dept, isProtocole, isMediaPlanif, isEvangelism, isGeneric: !isProtocole && !isMediaPlanif && !isEvangelism, specialKey });
              }

              // Trier : Mon département (générique) en premier, puis Media/Communication, puis le reste
              const sorted = [...deptSections].sort((a, b) => {
                const aPrio = a.isGeneric ? 0 : a.isMediaPlanif ? 1 : 2;
                const bPrio = b.isGeneric ? 0 : b.isMediaPlanif ? 1 : 2;
                return aPrio - bPrio;
              });

              const rows = sorted.map(({ dept, isProtocole, isMediaPlanif, isEvangelism }, idx) => (
                <EvtReveal key={dept.id} delay={idx + 1}>
                  <section className="mb-10">
                    {isProtocole ? (
                      <ProtocolSection
                        accentColor={dept.accent_color}
                        canViewAll={
                          dept.role_in_dept === 'leader' ||
                          dept.role_in_dept === 'chef' ||
                          profile?.is_admin === true ||
                          profile?.is_principal_pastor === true ||
                          !!profile?.pastor_category ||
                          (profile?.role_level ?? 0) >= 3
                        }
                      />
                    ) : isMediaPlanif ? (
                      <MediaCenterSection accentColor={dept.accent_color} />
                    ) : isEvangelism ? (
                      <EvangelismDashboardSection accentColor={dept.accent_color} />
                    ) : (
                      <DepartmentSection
                        departmentId={dept.id}
                        departmentName={dept.department_name}
                        accentColor={dept.accent_color}
                      />
                    )}
                  </section>
                </EvtReveal>
              ));

              return (
                <>
                  {rows}
                  {isPastoralStaff && !renderedSpecial.has('media_planif') && (
                    <EvtReveal delay={sorted.length + 1}>
                      <section className="mb-10">
                        <MediaCenterSection accentColor="text-accent-400" />
                      </section>
                    </EvtReveal>
                  )}
                </>
              );
            })()}

            {/* ═══════════════════════════════════════════════════════
               2. STATS ROW (membres uniquement)
               ═══════════════════════════════════════════════════════ */}
            {!isVisitor && (
            <EvtReveal delay={1}>
              <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 mb-10">
                {dataLoading
                  ? Array.from({ length: 4 }).map((_, i) => (
                      <div
                        key={i}
                        className="glass-card flex flex-col gap-3 p-5 animate-pulse"
                      >
                        <div className="h-5 w-20 rounded bg-white/5" />
                        <div className="h-10 w-16 rounded bg-white/5" />
                      </div>
                    ))
                  : stats.map((stat) => {
                      const Icon = stat.Icon;
                      return (
                        <div
                          key={stat.label}
                          className="glass-card group flex flex-col gap-3 p-5 sm:p-6 transition-all duration-300 hover:border-accent-400/20 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-accent-500/5 cursor-default"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs sm:text-sm text-muted font-sans leading-snug">
                              {stat.label}
                            </span>
                            <div className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl bg-white/5 transition-colors duration-300 group-hover:bg-accent-400/10">
                              <Icon className={`h-4 w-4 sm:h-5 sm:w-5 ${stat.color}`} />
                            </div>
                          </div>
                          <span className="text-3xl sm:text-4xl dash-name !font-black text-cream tabular-nums">
                            {stat.value}
                          </span>
                        </div>
                      );
                    })}
              </div>
            </EvtReveal>
            )}

            {/* ═══════════════════════════════════════════════════════
               3. UPCOMING EVENTS
               ═══════════════════════════════════════════════════════ */}
            <EvtReveal delay={2}>
              <section className="mb-10">
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-400/10">
                      <Calendar className="h-5 w-5 text-accent-400" />
                    </div>
                    <h2 className="text-headline-md dash-title !font-extrabold text-cream">
                      Prochains Événements
                    </h2>
                  </div>
                  <button
                    onClick={() => onNavigate('events')}
                    className="btn-ghost text-sm flex items-center gap-1.5"
                  >
                    Voir tout
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                {events.length === 0 ? (
                  <div className="glass-card flex flex-col items-center justify-center py-12 text-center">
                    <Calendar className="mb-3 h-10 w-10 text-muted/40" />
                    <p className="text-muted text-sm">
                      Aucun événement à venir
                    </p>
                  </div>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {events.slice(0, 3).map((evt) => {
                      const { day, month, full } = formatDate(evt.event_date);
                      const mine = eventRsvps[evt.id];
                      const counts = eventRsvpStats[evt.id] || { going: 0, maybe: 0 };
                      return (
                        <div
                          key={evt.id}
                          className="glass-card group flex flex-col overflow-hidden transition-all duration-300 hover:border-accent-400/20 hover:-translate-y-0.5"
                        >
                          <button
                            type="button"
                            onClick={() => onNavigate('events')}
                            className="relative block w-full text-left"
                          >
                            {evt.image_url ? (
                              <img
                                src={evt.image_url}
                                alt=""
                                aria-hidden="true"
                                loading="lazy"
                                className="h-32 w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                              />
                            ) : (
                              <div className="flex h-32 w-full items-center justify-center bg-gradient-to-br from-accent-600/20 via-ink-900 to-ink-950">
                                <Calendar className="h-9 w-9 text-accent-400/40" />
                              </div>
                            )}
                            <div className="absolute left-3 top-3 flex h-12 w-12 flex-col items-center justify-center rounded-xl bg-ink-950/80 ring-1 ring-white/10 backdrop-blur">
                              <span className="font-display text-base font-bold leading-none text-accent-400">{day}</span>
                              <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-wider text-accent-400/80">{month}</span>
                            </div>
                            <div className="p-4">
                              <h3 className="truncate text-sm font-semibold text-cream">{evt.title}</h3>
                              <p className="mt-1 text-[11px] text-muted">{full}</p>
                              <div className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                                <MapPin className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate">{evt.location || 'Lieu à confirmer'}</span>
                              </div>
                            </div>
                          </button>

                          <div className="mt-auto flex items-center justify-between gap-2 border-t border-white/5 px-2.5 py-2">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleEventResponse(evt.id, 'maybe')}
                                disabled={rsvpBusy === evt.id}
                                aria-pressed={mine === 'maybe'}
                                title="J’aime — ça m’intéresse"
                                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                                  mine === 'maybe'
                                    ? 'bg-rose-500/15 text-rose-300'
                                    : 'text-muted hover:bg-white/5 hover:text-cream'
                                }`}
                              >
                                <Heart className={`h-3.5 w-3.5 ${mine === 'maybe' ? 'fill-current' : ''}`} />
                                J’aime
                                {counts.maybe > 0 && <span className="tabular-nums">{counts.maybe}</span>}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleEventResponse(evt.id, 'going')}
                                disabled={rsvpBusy === evt.id}
                                aria-pressed={mine === 'going'}
                                title="Je confirme ma présence"
                                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                                  mine === 'going'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : 'text-muted hover:bg-white/5 hover:text-cream'
                                }`}
                              >
                                <CheckCircle className="h-3.5 w-3.5" />
                                Je confirme
                                {counts.going > 0 && <span className="tabular-nums">{counts.going}</span>}
                              </button>
                            </div>

                            <div className="relative" data-share-menu>
                              <button
                                type="button"
                                onClick={() => setShareKey(shareKey === `event:${evt.id}` ? null : `event:${evt.id}`)}
                                aria-label={`Partager l’événement ${evt.title}`}
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-white/5 hover:text-cream"
                              >
                                <Share2 className="h-4 w-4" />
                              </button>
                              {shareKey === `event:${evt.id}` && (
                                <div className="absolute bottom-full right-0 z-20 mb-2 w-44 overflow-hidden rounded-xl border border-line bg-ink-950 shadow-2xl shadow-black/50">
                                  <button type="button" onClick={() => shareEvent(evt, 'whatsapp')} className="block w-full px-3 py-2 text-left text-xs text-cream hover:bg-white/5">WhatsApp</button>
                                  <button type="button" onClick={() => shareEvent(evt, 'facebook')} className="block w-full px-3 py-2 text-left text-xs text-cream hover:bg-white/5">Facebook</button>
                                  <button type="button" onClick={() => shareEvent(evt, 'copy')} className="block w-full px-3 py-2 text-left text-xs text-cream hover:bg-white/5">Copier le lien</button>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </EvtReveal>

            {/* ═══════════════════════════════════════════════════════
               4. PRAYER REQUESTS
               ═══════════════════════════════════════════════════════ */}
            <EvtReveal delay={3}>
              <section className="mb-10">
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/10">
                      <Heart className="h-5 w-5 text-rose-400" />
                    </div>
                    <h2 className="text-headline-md dash-title !font-extrabold text-cream">
                      Requêtes de Prière
                    </h2>
                  </div>
                  <button
                    onClick={() => setShowPrayerForm((p) => !p)}
                    className="btn-ghost text-sm flex items-center gap-1.5"
                  >
                    <Plus className={`h-4 w-4 transition-transform duration-200 ${showPrayerForm ? 'rotate-45' : ''}`} />
                    Soumettre une requête
                  </button>
                </div>

                {/* Inline prayer form */}
                {showPrayerForm && (
                  <div className="glass-card p-5 mb-4 space-y-4 border-rose-500/15">
                    <textarea
                      rows={3}
                      placeholder="Partagez votre besoin de prière..."
                      value={newPrayerContent}
                      onChange={(e) => setNewPrayerContent(e.target.value)}
                      className="w-full rounded-xl bg-white/5 border border-white/10 px-4 py-3 text-sm text-cream placeholder:text-muted/50 focus:outline-none focus:ring-2 focus:ring-rose-500/30 focus:border-rose-500/30 resize-none"
                    />
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                      <label className="flex items-center gap-2 text-sm text-muted cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={newPrayerConfidential}
                          onChange={(e) => setNewPrayerConfidential(e.target.checked)}
                          className="h-4 w-4 rounded border-white/20 bg-white/5 text-rose-500 focus:ring-rose-500/30"
                        />
                        Rendre ma demande confidentielle (seul le pasteur verra)
                      </label>
                      <label className="flex items-center gap-2 text-sm text-muted cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={newPrayerAnonymous}
                          onChange={(e) => setNewPrayerAnonymous(e.target.checked)}
                          className="h-4 w-4 rounded border-white/20 bg-white/5 text-rose-500 focus:ring-rose-500/30"
                        />
                        Masquer mon nom (demande anonyme)
                      </label>
                    </div>
                    {/* Urgency selector */}
                    <div>
                      <label className="text-xs text-muted font-medium mb-2 block">Niveau d'urgence</label>
                      <div className="flex flex-wrap gap-2">
                        {([
                          ['basse', 'Basse', 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400', 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'],
                          ['normale', 'Normale', 'bg-sky-500/10 border-sky-500/20 text-sky-400', 'bg-sky-500/15 border-sky-500/40 text-sky-400'],
                          ['haute', 'Haute', 'bg-orange-500/10 border-orange-500/20 text-orange-400', 'bg-orange-500/15 border-orange-500/40 text-orange-400'],
                          ['urgente', 'Urgente', 'bg-red-500/10 border-red-500/20 text-red-400', 'bg-red-500/15 border-red-500/40 text-red-400'],
                        ] as const).map(([val, label, baseClasses, activeClasses]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setNewPrayerUrgency(val)}
                            className={`px-3.5 py-1.5 rounded-xl text-xs font-medium border transition-all duration-200 ${
                              newPrayerUrgency === val ? activeClasses : `${baseClasses} opacity-60 hover:opacity-100`
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 justify-end">
                      <button
                        onClick={() => setShowPrayerForm(false)}
                        className="btn-ghost text-sm px-4 py-2"
                      >
                        Annuler
                      </button>
                      <button
                        onClick={handleSubmitPrayer}
                        disabled={prayerSubmitting || !newPrayerContent.trim()}
                        className="btn-gold px-5 py-2 text-sm flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Send className="h-4 w-4" />
                        {prayerSubmitting ? 'Envoi en cours...' : 'Soumettre'}
                      </button>
                    </div>
                  </div>
                )}

                {prayers.length === 0 && !showPrayerForm ? (
                  <div className="glass-card flex flex-col items-center justify-center py-12 text-center">
                    <Heart className="mb-3 h-10 w-10 text-muted/40" />
                    <p className="text-muted text-sm">
                      Aucune requête de prière active
                    </p>
                  </div>
                ) : prayers.length > 0 ? (
                  <div className="space-y-3">
                    {prayers.slice(0, 5).map((prayer) => {
                      const isExpanded = expandedPrayer === prayer.id;
                      return (
                        <div key={prayer.id}>
                          <div
                            onClick={() => setExpandedPrayer(isExpanded ? null : prayer.id)}
                            className={`glass-card flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between transition-all duration-300 cursor-pointer hover:border-evangile-600/15 ${isExpanded ? 'border-rose-500/20' : ''}`}
                          >
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-1.5">
                                <span className="text-xs font-medium text-muted">
                                  {prayer.is_anonymous ? 'Anonyme' : (prayer.author_name || 'Anonyme')}
                                </span>
                                <span className="text-muted/30">·</span>
                                <span className="text-xs text-muted/70">
                                  {formatDate(prayer.created_at).full}
                                </span>
                                {prayer.status === 'praying' && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-400">
                                    <Heart className="h-3 w-3" />
                                    En prière
                                  </span>
                                )}
                                {(prayer as any).urgency && (prayer as any).urgency !== 'normale' && (
                                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                    (prayer as any).urgency === 'urgente' ? 'bg-red-500/15 text-red-400' :
                                    (prayer as any).urgency === 'haute' ? 'bg-orange-500/15 text-orange-400' :
                                    (prayer as any).urgency === 'basse' ? 'bg-emerald-500/15 text-emerald-400' :
                                    'bg-sky-500/15 text-sky-400'
                                  }`}>
                                    {(prayer as any).urgency === 'urgente' ? '🔴 Urgente' :
                                     (prayer as any).urgency === 'haute' ? '🟠 Haute' :
                                     (prayer as any).urgency === 'basse' ? '🟢 Basse' :
                                     (prayer as any).urgency}
                                  </span>
                                )}
                              </div>
                              <p className={`text-sm text-cream/90 leading-relaxed ${isExpanded ? '' : 'line-clamp-2'}`}>
                                {prayer.content}
                              </p>
                            </div>
                            <button
                              onClick={(e) => { e.stopPropagation(); handlePray(prayer.id); }}
                              disabled={prayer.status === 'praying'}
                              className={`flex shrink-0 items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium transition-all duration-200 active:scale-95 ${
                                prayer.status === 'praying'
                                  ? 'bg-amber-500/10 border-amber-500/20 text-amber-400 cursor-default'
                                  : 'bg-rose-500/10 border-rose-500/20 text-rose-400 hover:bg-rose-500/20 hover:border-rose-500/30'
                              }`}
                            >
                              <Heart className={`h-4 w-4 ${prayer.status === 'praying' ? 'fill-current' : ''}`} />
                              {prayer.status === 'praying' ? 'En prière' : 'Prier'}
                            </button>
                          </div>
                          {/* Inline expanded details */}
                          {isExpanded && (
                            <div className="glass-card mt-0 rounded-t-none border-t-0 p-4 space-y-3">
                              {prayer.status === 'praying' && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-400">
                                  <Heart className="h-3.5 w-3.5" />
                                  Cette requête est en cours de prière
                                </span>
                              )}
                              {(prayer as any).urgency && (prayer as any).urgency !== 'normale' && (
                                <div className="flex items-center gap-2 text-xs">
                                  <span className="text-muted">Urgence :</span>
                                  <span className={`font-medium ${
                                    (prayer as any).urgency === 'urgente' ? 'text-red-400' :
                                    (prayer as any).urgency === 'haute' ? 'text-orange-400' :
                                    (prayer as any).urgency === 'basse' ? 'text-emerald-400' :
                                    'text-sky-400'
                                  }`}>
                                    {(prayer as any).urgency === 'urgente' ? '🔴 Urgente' :
                                     (prayer as any).urgency === 'haute' ? '🟠 Haute' :
                                     (prayer as any).urgency === 'basse' ? '🟢 Basse' :
                                     (prayer as any).urgency}
                                  </span>
                                </div>
                              )}
                              {(prayer as any).expires_at && (
                                <div className="flex items-center gap-2 text-xs">
                                  <Clock className="h-3.5 w-3.5 text-muted" />
                                  <span className="text-muted">Expire le</span>
                                  <span className="text-cream/70 font-medium">
                                    {new Date((prayer as any).expires_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}
                                  </span>
                                </div>
                              )}
                              <div className="flex items-center justify-between pt-2 border-t border-white/5">
                                <span className="text-xs text-muted">
                                  {formatDate(prayer.created_at).full}
                                </span>
                                <button
                                  onClick={() => handlePray(prayer.id)}
                                  disabled={prayer.status === 'praying'}
                                  className={`flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium transition-all duration-200 active:scale-95 ${
                                    prayer.status === 'praying'
                                      ? 'bg-amber-500/10 border-amber-500/20 text-amber-400 cursor-default'
                                      : 'bg-rose-500/10 border-rose-500/20 text-rose-400 hover:bg-rose-500/20 hover:border-rose-500/30'
                                  }`}
                                >
                                  <Heart className={`h-4 w-4 ${prayer.status === 'praying' ? 'fill-current' : ''}`} />
                                  {prayer.status === 'praying' ? 'En prière' : 'Prier'}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    <div className="pt-2 text-center">
                      <button
                        onClick={() => onNavigate('communication')}
                        className="btn-ghost text-sm inline-flex items-center gap-1.5"
                      >
                        Voir toutes les requêtes
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ) : null}
              </section>
            </EvtReveal>

            {/* ═══════════════════════════════════════════════════════
               4b. DEMANDES REÇUES — chefs de département
               ═══════════════════════════════════════════════════════ */}
            {incomingDeptReqs.length > 0 && (
              <EvtReveal delay={3}>
                <section className="mb-10">
                  <div className="mb-5 flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-500/10">
                      <ClipboardList className="h-5 w-5 text-purple-400" />
                    </div>
                    <div>
                      <h2 className="text-headline-md dash-title !font-extrabold text-cream">Demandes reçues</h2>
                      <p className="text-xs text-muted">Membres souhaitant rejoindre votre département</p>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {incomingDeptReqs.map((req) => (
                      <div key={req.id} className="glass-card p-5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-cream">
                              {req.requester?.full_name || req.requester?.email || 'Membre'}
                            </p>
                            <p className="mt-0.5 text-xs text-muted">
                              {req.department_name} · {formatDate(req.created_at).full}
                            </p>
                            {req.requester?.phone && (
                              <p className="mt-0.5 text-xs text-muted">{req.requester.phone}</p>
                            )}
                          </div>
                          <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 text-[10px] font-bold uppercase text-amber-300">
                            En attente
                          </span>
                        </div>

                        {req.message && (
                          <p className="mt-3 border-l-2 border-line pl-3 text-sm leading-relaxed text-cream/80">
                            {req.message}
                          </p>
                        )}

                        <div className="mt-4 flex gap-2">
                          <button
                            onClick={() => handleIncomingDeptRequest(req, true)}
                            disabled={deptReqProcessing === req.id}
                            className="btn-gold px-4 py-2 text-xs disabled:opacity-50"
                          >
                            {deptReqProcessing === req.id ? '…' : 'Accepter'}
                          </button>
                          <button
                            onClick={() => handleIncomingDeptRequest(req, false)}
                            disabled={deptReqProcessing === req.id}
                            className="btn-ghost px-4 py-2 text-xs disabled:opacity-50"
                          >
                            Refuser
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </EvtReveal>
            )}

            {/* ═══════════════════════════════════════════════════════
               5. MEMBERSHIP / MON DÉPARTEMENT
               ═══════════════════════════════════════════════════════ */}
            <EvtReveal delay={4}>
              <section id="devenir-membre" className="mb-10 scroll-mt-24">
                <div className="flex items-center gap-3 mb-5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10">
                    <Users className="h-5 w-5 text-emerald-400" />
                  </div>
                  <h2 className="text-headline-md dash-title !font-extrabold text-cream">
                    {isVisitor ? 'Devenir membre' : 'Mon Département'}
                  </h2>
                </div>

                {dataLoading ? (
                  <div className="glass-card p-5 sm:p-6 animate-pulse">
                    <div className="h-5 w-40 rounded bg-white/5 mb-4" />
                    <div className="h-4 w-64 rounded bg-white/5 mb-2" />
                    <div className="h-4 w-48 rounded bg-white/5" />
                  </div>
                ) : (
                  <div className="space-y-4">
                    {departments.length > 0 && (
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {departments.map((dept) => (
                          <div
                            key={dept.id}
                            className="glass-card group p-5 transition-all duration-300 hover:border-accent-400/20 hover:-translate-y-0.5"
                          >
                            <div className="flex items-start gap-4">
                              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent-400/10 ring-1 ring-accent-500/20 transition-colors duration-300 group-hover:bg-accent-400/15">
                                <Star className="h-5 w-5 text-accent-400" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <h3 className="text-base font-semibold text-cream truncate">
                                  {dept.department_name}
                                </h3>
                                {dept.position_name && (
                                  <p className="mt-0.5 text-sm text-accent-400 font-medium">
                                    {dept.position_name}
                                  </p>
                                )}
                              </div>
                            </div>
                            <DeptMemberCount departmentId={dept.id} />
                            {dept.meeting_schedule ? (
                              <div className="mt-3 flex items-center gap-2 text-xs text-muted rounded-lg bg-white/3 px-3 py-2">
                                <Clock className="h-3.5 w-3.5 shrink-0 text-emerald-400/70" />
                                <span>Réunion hebdomadaire —</span>
                                <span className="text-cream/70 font-medium">{dept.meeting_schedule}</span>
                              </div>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    )}

                    {isVisitor ? (
                      <div className="glass-card border-sky-400/15 p-5 sm:p-6">
                        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                          <div className="max-w-xl">
                            <p className="text-sm font-semibold text-cream">
                              Vous êtes enregistré comme visiteur
                            </p>
                            <p className="mt-1 text-xs leading-relaxed text-muted">
                              À La Conquête, est membre la personne qui a rempli le formulaire et déclaré
                              « Je suis membre ». Faites votre déclaration pour pouvoir rejoindre un département.
                            </p>
                          </div>
                          <button
                            onClick={handleDeclareMember}
                            disabled={declareMemberSubmitting}
                            className="btn-gold shrink-0 px-5 py-3 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {declareMemberSubmitting ? 'Enregistrement…' : 'Je suis membre de l’église'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {departments.length > 0 && (
                          <div className="glass-card p-5 sm:p-6">
                            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                              <div className="max-w-xl">
                                <p className="text-sm font-semibold text-cream">
                                  {departments.length === 1
                                    ? 'Vous êtes membre d’un département'
                                    : `Vous êtes membre de ${departments.length} départements`}
                                </p>
                                <p className="mt-1 text-xs leading-relaxed text-accent-400">
                                  {departments.map((d) => d.department_name).join(' · ')}
                                </p>
                                <p className="mt-2 text-[11px] leading-relaxed text-muted/80">
                                  Les appartenances se cumulent : vous pouvez servir dans plusieurs
                                  départements, chacun avec ses créneaux et ses responsables.
                                </p>
                              </div>
                              {openJoinable.some((d) => !pendingDeptIds.includes(d.id)) && (
                                <button
                                  type="button"
                                  onClick={() => setShowJoinCard((v) => !v)}
                                  className="btn-ghost shrink-0 px-4 py-2.5 text-sm"
                                >
                                  <Plus className={`h-4 w-4 transition-transform ${showJoinCard ? 'rotate-45' : ''}`} />
                                  {showJoinCard ? 'Fermer' : 'Rejoindre un autre département'}
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {(departments.length === 0 || showJoinCard) && (
                          <div className="glass-card p-5 sm:p-6">
                            <div className="mb-4">
                              <p className="text-sm font-semibold text-cream">
                                {departments.length > 0 ? 'Rejoindre un autre département' : 'Rejoindre un département'}
                              </p>
                              <p className="mt-1 text-xs leading-relaxed text-muted">
                                Média &amp; Communication, Évangélisation et Protocole sont ouverts aux demandes. Les autres
                                départements s’ouvriront au fur et à mesure de leur configuration.
                              </p>
                            </div>

                        {pendingDeptIds.length > 0 && (
                          <div className="mb-4 flex flex-wrap gap-2">
                            {pendingDeptIds.map((id) => {
                              const d = joinableDepts.find((x) => x.id === id);
                              return (
                                <span
                                  key={id}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/25 bg-amber-400/10 px-3 py-1.5 text-xs font-medium text-amber-300"
                                >
                                  <Clock className="h-3.5 w-3.5" />
                                  {d?.name || 'Département'} — demande en attente
                                </span>
                              );
                            })}
                          </div>
                        )}

                        {openJoinable.length === 0 ? (
                          <p className="py-4 text-center text-sm text-muted">
                            {departments.length > 0
                              ? 'Vous êtes déjà membre de tous les départements ouverts aux demandes.'
                              : 'Aucun département disponible pour le moment.'}
                          </p>
                        ) : !showJoinForm ? (
                          openJoinable.every((d) => pendingDeptIds.includes(d.id)) ? (
                            <p className="py-4 text-center text-sm text-muted">
                              Votre demande est en attente de validation par le chef du département.
                            </p>
                          ) : (
                          <button
                            onClick={() => setShowJoinForm(true)}
                            className="btn-gold px-4 py-2.5 text-sm"
                          >
                            <Plus className="h-4 w-4" />
                            Je veux devenir membre
                          </button>
                          )
                        ) : (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (!joinDeptId) {
                                addToast('Choisissez un département.', 'error');
                                return;
                              }
                              const name = openJoinable.find((d) => d.id === joinDeptId)?.name || 'Département';
                              handleRequestDept(joinDeptId, name, joinMotivation);
                            }}
                            className="space-y-3"
                          >
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-muted">
                                Département souhaité
                              </label>
                              <select
                                value={joinDeptId}
                                onChange={(e) => setJoinDeptId(e.target.value)}
                                className="input-surface w-full px-3 py-2.5 text-sm"
                              >
                                <option value="">— Choisir un département —</option>
                                {openJoinable
                                  .filter((d) => !pendingDeptIds.includes(d.id))
                                  .map((d) => (
                                    <option key={d.id} value={d.id}>{d.name}</option>
                                  ))}
                              </select>
                            </div>

                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-muted">
                                Votre motivation
                              </label>
                              <textarea
                                value={joinMotivation}
                                onChange={(e) => setJoinMotivation(e.target.value)}
                                rows={3}
                                placeholder="En quelques mots, pourquoi souhaitez-vous rejoindre ce département ?"
                                className="input-surface w-full resize-none px-3 py-2.5 text-sm"
                              />
                              <p className={`mt-1 text-[11px] ${joinMotivation.trim().length >= 10 ? 'text-muted' : 'text-amber-400'}`}>
                                {joinMotivation.trim().length} / 10 caractères minimum — cette motivation sera lue par le chef du département.
                              </p>
                            </div>

                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => { setShowJoinForm(false); setJoinDeptId(''); setJoinMotivation(''); }}
                                className="btn-ghost px-4 py-2 text-sm"
                              >
                                Annuler
                              </button>
                              <button
                                type="submit"
                                disabled={!joinDeptId || joinMotivation.trim().length < 10 || deptRequestSubmitting}
                                className="btn-gold px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {deptRequestSubmitting ? 'Envoi…' : 'Envoyer ma demande'}
                              </button>
                            </div>
                          </form>
                        )}

                        {closedJoinable.length > 0 && (
                          <details className="mt-4 border-t border-line pt-3">
                            <summary className="cursor-pointer text-xs font-medium text-muted transition-colors hover:text-cream">
                              Autres départements (bientôt disponibles)
                            </summary>
                            <ul className="mt-2 space-y-1.5">
                              {closedJoinable.map((d) => (
                                <li key={d.id} className="text-xs leading-relaxed text-muted/80">
                                  <span className="text-cream/70">{d.name}</span> — veuillez patienter le temps que ce département soit configuré.
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {!isVisitor && (
                  <div className="mt-4 pt-4 border-t border-line">
                    <button
                      onClick={() => setShowRoleRequest(true)}
                      className="text-xs text-muted hover:text-accent-400 transition-colors flex items-center gap-1.5"
                    >
                      <Shield className="h-3.5 w-3.5" />
                      Demander un rôle (membre, serviteur, chef de département)
                    </button>
                  </div>
                )}
              </section>
            </EvtReveal>

            {/* ═══════════════════════════════════════════════════════
               5bis. MES CRÉNEAUX — réponse des serviteurs
               ═══════════════════════════════════════════════════════ */}
            {!isVisitor && canServe && myCreneaux.length > 0 && (
              <EvtReveal delay={5}>
                <section className="mb-10">
                  <div className="flex items-center gap-3 mb-5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/10">
                      <Clock className="h-5 w-5 text-sky-400" />
                    </div>
                    <div>
                      <h2 className="text-headline-md dash-title !font-extrabold text-cream">Mes créneaux</h2>
                      <p className="mt-1 text-xs text-muted">
                        Confirmez votre disponibilité auprès du responsable.
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    {myCreneaux.map((c) => {
                      const st = myCreneauStatus[c.id];
                      const busy = creneauBusy === c.id;
                      return (
                        <div key={c.id} className="glass-card p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <h3 className="truncate text-sm font-semibold text-cream">{c.title}</h3>
                              <p className="mt-1 text-[11px] text-muted">
                                <span className="rounded-full bg-white/10 px-2 py-0.5">
                                  {CRENEAU_TYPE_LABELS[c.type] || c.type}
                                </span>
                              </p>
                            </div>
                            {st && (
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  st === 'accepte'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : st === 'termine'
                                      ? 'bg-sky-500/15 text-sky-300'
                                      : 'bg-red-500/15 text-red-300'
                                }`}
                              >
                                {st === 'accepte' ? 'Accepté' : st === 'termine' ? 'Exécuté' : 'Décliné'}
                              </span>
                            )}
                          </div>

                          <div className="mt-3 space-y-1 text-xs text-muted">
                            <p className="flex items-center gap-1.5">
                              <Calendar className="h-3.5 w-3.5" />
                              {formatDate(c.date).full}
                              <span className="flex items-center gap-1 ml-2">
                                <Clock className="h-3.5 w-3.5" />
                                {(c.start_time || '').slice(0, 5)}
                                {c.end_time ? ` – ${c.end_time.slice(0, 5)}` : ''}
                              </span>
                            </p>
                            {c.location && (
                              <p className="flex items-center gap-1.5">
                                <MapPin className="h-3.5 w-3.5" />
                                {c.location}
                              </p>
                            )}
                          </div>

                          {c.description && (
                            <p className="mt-3 rounded-lg bg-white/5 p-2.5 text-xs leading-relaxed text-cream/70">
                              {c.description}
                            </p>
                          )}

                          <div className="mt-3 flex flex-wrap gap-2">
                            {(!st || st === 'refuse') && (
                              <>
                                <button
                                  onClick={() => handleCreneauResponse(c.id, 'accepte')}
                                  disabled={busy}
                                  className="btn-gold px-3 py-2 text-xs disabled:opacity-50"
                                >
                                  <CheckCircle className="h-3.5 w-3.5" /> J'accepte
                                </button>
                                {!st && (
                                  <button
                                    onClick={() => handleCreneauResponse(c.id, 'refuse')}
                                    disabled={busy}
                                    className="btn-ghost px-3 py-2 text-xs disabled:opacity-50"
                                  >
                                    <X className="h-3.5 w-3.5" /> Je ne peux pas
                                  </button>
                                )}
                              </>
                            )}
                            {st === 'accepte' && (
                              <>
                                <button
                                  onClick={() => handleCreneauResponse(c.id, 'termine')}
                                  disabled={busy}
                                  className="btn-gold px-3 py-2 text-xs disabled:opacity-50"
                                >
                                  <CheckCircle className="h-3.5 w-3.5" /> Marquer exécuté
                                </button>
                                <button
                                  onClick={() => handleCreneauResponse(c.id, 'refuse')}
                                  disabled={busy}
                                  className="btn-ghost px-3 py-2 text-xs disabled:opacity-50"
                                >
                                  Me désister
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </EvtReveal>
            )}

            {/* ═══════════════════════════════════════════════════════
               6. MES DEMANDES & RÉPONSES
               ═══════════════════════════════════════════════════════ */}
            <EvtReveal delay={5}>
              <section className="mb-10">
                <div className="flex items-center gap-3 mb-5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/10">
                    <ClipboardList className="h-5 w-5 text-cyan-400" />
                  </div>
                  <h2 className="text-headline-md dash-title !font-extrabold text-cream">Mes Demandes & Réponses</h2>
                </div>

                {myRequestsLoading ? (
                  <div className="glass-card p-5 animate-pulse"><div className="h-4 w-40 bg-white/5 rounded" /></div>
                ) : myRequests.length === 0 ? (
                  <div className="glass-card flex flex-col items-center justify-center py-10 text-center">
                    <ClipboardList className="mb-3 h-10 w-10 text-muted/40" />
                    <p className="text-muted text-sm">Aucune demande envoyée</p>
                    <p className="text-xs text-muted/60 mt-1">Utilisez l'Espace Pastoral ci-dessous pour soumettre vos premières demandes.</p>
                  </div>
                ) : (
                  <div className="glass-card divide-y divide-white/5">
                    {myRequests.map((req) => (
                      <div key={req.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3">
                        <div className="flex items-center gap-3 flex-1 min-w-0">
                          <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${req.type === 'visit' ? 'bg-amber-500/10' : req.type === 'prayer' ? 'bg-rose-500/10' : 'bg-emerald-500/10'}`}>
                            {req.type === 'visit' ? <MapPin className="h-4 w-4 text-amber-400" /> : req.type === 'prayer' ? <Heart className="h-4 w-4 text-rose-400" /> : <Users className="h-4 w-4 text-emerald-400" />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-cream truncate">{req.label}</p>
                            <p className="text-xs text-muted/60">{new Date(req.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 sm:gap-4">
                          {req.response && (
                            <div className="flex items-start gap-2 max-w-[200px]">
                              <CheckCircle className="h-4 w-4 text-emerald-400 mt-0.5 shrink-0" />
                              <div>
                                <p className="text-xs font-medium text-emerald-400">Réponse reçue</p>
                                <p className="text-xs text-muted line-clamp-2">{req.response}</p>
                              </div>
                            </div>
                          )}
                          {(req.type === 'prayer' || req.type === 'testimony') && (
                            <button
                              onClick={() => handleDeleteMyItem(req)}
                              disabled={deletingItemId === req.type + req.id}
                              title={req.type === 'prayer' ? 'Supprimer cette requête' : 'Supprimer ce témoignage'}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line text-muted transition hover:border-red-500/40 hover:text-red-400 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <span className={`shrink-0 text-[11px] font-medium px-2.5 py-1 rounded-full ${
                            req.status === 'en_attente' || req.status === 'pending' ? 'bg-amber-500/15 text-amber-400' :
                            req.status === 'accepte' || req.status === 'repondu' || req.status === 'answered' ? 'bg-emerald-500/15 text-emerald-400' :
                            req.status === 'refuse' || req.status === 'rejected' ? 'bg-red-500/15 text-red-400' :
                            req.status === 'approved' || req.status === 'published' ? 'bg-emerald-500/15 text-emerald-400' :
                            'bg-sky-500/15 text-sky-400'
                          }`}>
                            {req.status === 'en_attente' || req.status === 'pending' ? 'En attente' :
                             req.status === 'accepte' ? 'Acceptée' :
                             req.status === 'refuse' || req.status === 'rejected' ? 'Refusée' :
                             req.status === 'repondu' || req.status === 'answered' ? 'Répondue' :
                             req.status === 'received' ? 'Reçue' :
                             req.status === 'praying' || req.status === 'en_priere' ? 'En prière' :
                             req.status === 'approved' ? 'Publié' :
                             req.status === 'published' ? 'Publié' :
                             req.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </EvtReveal>

            {/* ═══════════════════════════════════════════════════════
               6b. MON COMPTE
               ═══════════════════════════════════════════════════════ */}
            <EvtReveal delay={5}>
              <section className="mb-10">
                <div className="flex items-center gap-3 mb-5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-500/10">
                    <KeyRound className="h-5 w-5 text-slate-300" />
                  </div>
                  <h2 className="text-headline-md dash-title !font-extrabold text-cream">Mon Compte</h2>
                </div>

                <div className="glass-card overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setAccountOpen(o => !o)}
                    aria-expanded={accountOpen}
                    className="w-full p-5 flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-500/10">
                        <KeyRound className="h-[18px] w-[18px] text-slate-300" />
                      </div>
                      <div>
                        <span className="block text-sm sm:text-base font-semibold text-cream">Mot de passe et sécurité</span>
                        <span className="block text-xs text-muted mt-0.5">
                          {user?.app_metadata?.provider === 'google' ? 'Compte Google — définir un mot de passe' : 'Changer mon mot de passe'}
                        </span>
                      </div>
                    </div>
                    <ChevronDown className={`h-5 w-5 shrink-0 text-muted transition-transform duration-300 ${accountOpen ? 'rotate-180' : ''}`} />
                  </button>
                  <div className={`overflow-hidden transition-all duration-300 ${accountOpen ? 'max-h-[1200px] opacity-100' : 'max-h-0 opacity-0'}`}>
                    <div className="border-t border-line p-5 sm:p-6">
                      <p className="text-xs text-muted mb-4">
                        {user?.app_metadata?.provider === 'google'
                          ? 'Votre compte a été créé avec Google. Définir un mot de passe ici permettra aussi la connexion directe avec votre adresse e-mail.'
                          : 'Choisissez un mot de passe difficile à deviner, différent de vos autres comptes.'}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium text-muted mb-1.5">Nouveau mot de passe</label>
                          <input
                            type="password"
                            value={pwForm.next}
                            onChange={(e) => setPwForm((f) => ({ ...f, next: e.target.value }))}
                            autoComplete="new-password"
                            className="w-full px-4 py-3 rounded-xl bg-white/5 border border-line text-cream text-sm outline-none focus:border-accent-400/50 transition"
                            placeholder="••••••••"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-muted mb-1.5">Confirmer le mot de passe</label>
                          <input
                            type="password"
                            value={pwForm.confirm}
                            onChange={(e) => setPwForm((f) => ({ ...f, confirm: e.target.value }))}
                            autoComplete="new-password"
                            className="w-full px-4 py-3 rounded-xl bg-white/5 border border-line text-cream text-sm outline-none focus:border-accent-400/50 transition"
                            placeholder="••••••••"
                          />
                        </div>
                      </div>
                      <div className="mt-4 flex justify-end">
                        <button
                          onClick={handlePasswordChange}
                          disabled={pwBusy || !pwForm.next || !pwForm.confirm}
                          className="btn-gold w-full sm:w-auto px-5 py-2.5 text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {pwBusy ? 'Enregistrement…' : 'Mettre à jour le mot de passe'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            </EvtReveal>

            {/* ═══════════════════════════════════════════════════════
               7. ESPACE PASTORAL
               ═══════════════════════════════════════════════════════ */}
            <EvtReveal delay={6}>
              <section className="mb-10">
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-500/10">
                      <BookOpen className="h-5 w-5 text-purple-400" />
                    </div>
                    <h2 className="text-headline-md dash-title !font-extrabold text-cream">Espace Pastoral</h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => setOpenAccordion(1)} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-amber-400 bg-amber-500/10 border border-amber-500/20 hover:bg-amber-500/20 transition">
                      <MapPin className="h-3.5 w-3.5" /> Visite
                    </button>
                    <button onClick={() => setOpenAccordion(2)} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-rose-400 bg-rose-500/10 border border-rose-500/20 hover:bg-rose-500/20 transition">
                      <Heart className="h-3.5 w-3.5" /> Prière
                    </button>
                    <button onClick={() => setOpenAccordion(3)} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-sky-400 bg-sky-500/10 border border-sky-500/20 hover:bg-sky-500/20 transition">
                      <Star className="h-3.5 w-3.5" /> Auto-éval
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  {/* ── Accordion 1: Demande de Visite Pastorale ── */}
                  <div className="glass-card overflow-hidden">
                    <button onClick={() => setOpenAccordion(openAccordion === 1 ? null : 1)} className="w-full p-5 flex items-center justify-between cursor-pointer">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/10"><MapPin className="h-[18px] w-[18px] text-amber-400" /></div>
                        <span className="text-sm sm:text-base font-semibold text-cream">Demande de Visite Pastorale</span>
                      </div>
                      <ChevronDown className={`h-5 w-5 text-muted transition-transform duration-300 ${openAccordion === 1 ? 'rotate-180' : ''}`} />
                    </button>
                    <div className={`overflow-hidden transition-all duration-300 ${openAccordion === 1 ? 'max-h-[2000px] opacity-100' : 'max-h-0 opacity-0'}`}>
                      <div className="p-5 pt-0 space-y-4">
                        <div className="flex items-start gap-3 rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
                          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                          <div>
                            <p className="text-sm font-medium text-cream">Demande de visite momentanément indisponible</p>
                            <p className="mt-1 text-xs leading-relaxed text-muted">
                              Le formulaire est en maintenance. Pour demander une visite pastorale en attendant,
                              contactez directement l'église par téléphone ou WhatsApp.
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* ── Accordion 2: Requête de Prière ── */}
                  <div className="glass-card overflow-hidden">
                    <button onClick={() => setOpenAccordion(openAccordion === 2 ? null : 2)} className="w-full p-5 flex items-center justify-between cursor-pointer">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-500/10"><Heart className="h-[18px] w-[18px] text-rose-400" /></div>
                        <span className="text-sm sm:text-base font-semibold text-cream">Requête de Prière</span>
                      </div>
                      <ChevronDown className={`h-5 w-5 text-muted transition-transform duration-300 ${openAccordion === 2 ? 'rotate-180' : ''}`} />
                    </button>
                    <div className={`overflow-hidden transition-all duration-300 ${openAccordion === 2 ? 'max-h-[2000px] opacity-100' : 'max-h-0 opacity-0'}`}>
                      <div className="p-5 pt-0 space-y-4">
                        <p className="text-xs text-muted">Partagez vos besoins et intentions de prière. Choisissez le niveau de confidentialité souhaité.</p>
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="text-sm font-medium text-cream">Nom et prénom</label>
                            <label className="flex items-center gap-2 cursor-pointer text-xs text-muted hover:text-cream transition">
                              <input type="checkbox" checked={pastoralPrayerForm.hideName} onChange={(e) => setPastoralPrayerForm({ ...pastoralPrayerForm, hideName: e.target.checked })} className="rounded border-line bg-white/5 text-accent-400 focus:ring-accent-500/30" />
                              Masquer mon nom
                            </label>
                          </div>
                          <input type="text" value={pastoralPrayerForm.hideName ? '' : pastoralPrayerForm.name} disabled={pastoralPrayerForm.hideName} onChange={(e) => setPastoralPrayerForm({ ...pastoralPrayerForm, name: e.target.value })} className="w-full px-4 py-3 rounded-xl bg-white/5 border border-line text-cream text-sm outline-none focus:border-accent-400/50 transition disabled:opacity-40" placeholder="Votre nom" />
                        </div>
                        <div>
                          <label className="text-sm font-medium text-cream mb-1.5 block">E-mail</label>
                          <input type="email" value={pastoralPrayerForm.email} onChange={(e) => setPastoralPrayerForm({ ...pastoralPrayerForm, email: e.target.value })} className="w-full px-4 py-3 rounded-xl bg-white/5 border border-line text-cream text-sm outline-none focus:border-accent-400/50 transition" placeholder="votre@email.com" />
                        </div>
                        <div>
                          <label className="text-sm font-medium text-cream mb-1.5 block">Votre besoin / Intention de prière *</label>
                          <textarea value={pastoralPrayerForm.content} onChange={(e) => setPastoralPrayerForm({ ...pastoralPrayerForm, content: e.target.value })} className="w-full px-4 py-3 rounded-xl bg-white/5 border border-line text-cream text-sm outline-none focus:border-accent-400/50 transition min-h-[120px] resize-y" placeholder="Décrivez votre besoin de prière…" />
                        </div>
                        <div>
                          <label className="text-sm font-medium text-cream mb-2 block">Confidentialité</label>
                          <div className="flex flex-col gap-2">
                            {([
                              ['public', 'Publique', "Visible par tous les membres de l'église"],
                              ['pastoral', 'Équipe pastorale uniquement', 'Visible par le pasteur, anciens et diacres'],
                              ['confidentiel', 'Confidentielle', 'Visible par le pasteur uniquement'],
                            ] as const).map(([val, label, desc]) => (
                              <label key={val} className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all duration-200 ${pastoralPrayerForm.visibility === val ? 'bg-accent-400/10 border-accent-400/30 text-accent-400' : 'bg-white/3 border-line text-cream/80 hover:bg-white/5'}`}>
                                <input type="radio" name="pastoral-prayer-visibility" value={val} checked={pastoralPrayerForm.visibility === val} onChange={() => setPastoralPrayerForm({ ...pastoralPrayerForm, visibility: val })} className="mt-0.5" />
                                <div>
                                  <span className="text-sm font-medium block">{label}</span>
                                  <span className={`text-xs ${pastoralPrayerForm.visibility === val ? 'text-accent-400/70' : 'text-muted'}`}>{desc}</span>
                                </div>
                              </label>
                            ))}
                          </div>
                        </div>
                        <button onClick={handlePastoralPrayerSubmit} disabled={pastoralPrayerSubmitting} className="btn-gold w-full sm:w-auto px-6 py-3 text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50">
                          {pastoralPrayerSubmitting ? 'Envoi en cours…' : 'Envoyer la requête'}
                          {!pastoralPrayerSubmitting && <Send className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* ── Accordion 3: Auto-évaluation Spirituelle ── */}
                  <div className="glass-card overflow-hidden">
                    <button onClick={() => setOpenAccordion(openAccordion === 3 ? null : 3)} className="w-full p-5 flex items-center justify-between cursor-pointer">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/10"><Star className="h-[18px] w-[18px] text-sky-400" /></div>
                        <span className="text-sm sm:text-base font-semibold text-cream">Auto-évaluation Spirituelle</span>
                      </div>
                      <ChevronDown className={`h-5 w-5 text-muted transition-transform duration-300 ${openAccordion === 3 ? 'rotate-180' : ''}`} />
                    </button>
                    <div className={`overflow-hidden transition-all duration-300 ${openAccordion === 3 ? 'max-h-[2000px] opacity-100' : 'max-h-0 opacity-0'}`}>
                      <div className="p-5 pt-0 space-y-6">
                        <p className="text-xs text-muted">Évaluez votre croissance spirituelle à travers 4 domaines clés. Soyez honnête — ce questionnaire est personnel et confidentiel.</p>

                        {evalSubmitted ? (
                          <div className="space-y-4">
                            <div className={`p-5 rounded-2xl border ${evalScore >= 30 ? 'bg-emerald-500/10 border-emerald-500/30' : evalScore >= 20 ? 'bg-amber-500/10 border-amber-500/30' : 'bg-sky-500/10 border-sky-500/30'}`}>
                              <div className="flex items-center gap-3 mb-3">
                                <div className={`flex h-12 w-12 items-center justify-center rounded-full ${evalScore >= 30 ? 'bg-emerald-500/20' : evalScore >= 20 ? 'bg-amber-500/20' : 'bg-sky-500/20'}`}>
                                  <Star className={`h-6 w-6 ${evalScore >= 30 ? 'text-emerald-400' : evalScore >= 20 ? 'text-amber-400' : 'text-sky-400'}`} />
                                </div>
                                <div>
                                  <p className={`text-2xl font-display font-bold ${evalScore >= 30 ? 'text-emerald-400' : evalScore >= 20 ? 'text-amber-400' : 'text-sky-400'}`}>{evalScore}/36</p>
                                  <p className="text-xs text-muted">points sur 36</p>
                                </div>
                              </div>
                              <p className={`text-sm leading-relaxed ${evalScore >= 30 ? 'text-emerald-300' : evalScore >= 20 ? 'text-amber-300' : 'text-sky-300'}`}>
                                {evalScore >= 30
                                  ? "Bravo pour votre constance ! Continuez à persévérer et pensez à encadrer d'autres chrétiens."
                                  : evalScore >= 20
                                    ? 'Vous êtes sur la bonne voie, mais certains aspects méritent d\'être fortifiés.'
                                    : 'Ne vous découragez pas. Le parcours spirituel connaît des saisons. Nous sommes là pour vous accompagner.'}
                              </p>
                              {evalWantInterview && (
                                <p className="mt-3 text-sm text-accent-400 font-medium">🙏 Un pasteur vous contactera bientôt pour un entretien personnalisé.</p>
                              )}
                            </div>
                            <button onClick={resetEval} className="btn-ghost text-sm px-4 py-2">Recommencer l'évaluation</button>
                          </div>
                        ) : (
                          <>
                            {(['Intimité avec Dieu', 'Vie Communautaire', 'Service et Mission', 'Transformation du Caractère'] as const).map((cat) => {
                              const catQuestions = EVAL_QUESTIONS.filter((q) => q.cat === cat);
                              const answered = catQuestions.filter((q) => evalAnswers[q.id] !== undefined).length;
                              const isOpen = openEvalCat === cat;
                              return (
                                <div key={cat} className="rounded-xl border border-line overflow-hidden">
                                  <button
                                    type="button"
                                    onClick={() => setOpenEvalCat(isOpen ? null : cat)}
                                    className="w-full p-3.5 flex items-center justify-between hover:bg-white/3 transition"
                                  >
                                    <div className="flex items-center gap-2.5">
                                      <span className="h-1.5 w-1.5 rounded-full bg-evangile-600" />
                                      <span className="text-sm font-medium text-cream">{cat}</span>
                                      <span className="text-[10px] text-muted">{answered}/{catQuestions.length}</span>
                                    </div>
                                    <ChevronDown className={`h-4 w-4 text-muted transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
                                  </button>
                                  <div className={`overflow-hidden transition-all duration-300 ${isOpen ? 'max-h-[1000px] opacity-100' : 'max-h-0 opacity-0'}`}>
                                    <div className="px-3.5 pb-4 space-y-4">
                                      {catQuestions.map((q) => (
                                        <div key={q.id}>
                                          <label className="text-sm font-medium text-cream mb-2 block leading-snug">{q.q}</label>
                                          <div className="flex flex-wrap gap-2">
                                            {q.opts.map((opt, oi) => (
                                              <button
                                                key={opt}
                                                onClick={() => setEvalAnswers((prev) => ({ ...prev, [q.id]: oi }))}
                                                className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-all duration-200 ${evalAnswers[q.id] === oi ? 'bg-accent-400/15 border-accent-400/40 text-accent-400' : 'bg-white/3 border-line text-cream/70 hover:bg-white/5 hover:text-cream'}`}
                                              >
                                                {opt}
                                              </button>
                                            ))}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}

                            <div className="border-t border-line pt-4">
                              <label className="text-sm font-medium text-cream mb-2 block">Souhaitez-vous planifier un entretien pastoral ?</label>
                              <div className="flex gap-3">
                                <button onClick={() => setEvalWantInterview(true)} className={`px-5 py-2.5 rounded-xl text-sm font-medium border transition-all duration-200 ${evalWantInterview ? 'bg-accent-400/15 border-accent-400/40 text-accent-400' : 'bg-white/3 border-line text-cream/70 hover:bg-white/5'}`}>Oui</button>
                                <button onClick={() => setEvalWantInterview(false)} className={`px-5 py-2.5 rounded-xl text-sm font-medium border transition-all duration-200 ${!evalWantInterview ? 'bg-white/5 border-cream/20 text-cream' : 'bg-white/3 border-line text-cream/70 hover:bg-white/5'}`}>Non</button>
                              </div>
                            </div>

                            <button onClick={handleEvalSubmit} className="btn-gold w-full sm:w-auto px-6 py-3 text-sm font-medium flex items-center justify-center gap-2">
                              <CheckCircle className="h-4 w-4" />
                              Voir mon résultat
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            </EvtReveal>

            {/* ═══════════════════════════════════════════════════════
               7. TÉMOIGNAGE
               ═══════════════════════════════════════════════════════ */}
            <EvtReveal delay={8}>
              <section className="mb-10">
                <div className="flex flex-col gap-3 mb-5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-400/10">
                      <Sparkles className="h-5 w-5 text-accent-400" />
                    </div>
                    <h2 className="text-headline-md dash-title !font-extrabold text-cream">
                      Témoignage
                    </h2>
                  </div>
                  {!testimonySubmitted && (
                    <button
                      onClick={() => setShowTestimonyForm(p => !p)}
                      className="btn-ghost text-xs sm:text-sm px-3.5 py-2 flex items-center gap-1.5 self-start sm:self-auto shrink-0"
                    >
                      <Plus className={`h-3.5 w-3.5 sm:h-4 sm:w-4 transition-transform duration-200 ${showTestimonyForm ? 'rotate-45' : ''}`} />
                      Partager mon témoignage
                    </button>
                  )}
                </div>

                {testimonySubmitted ? (
                  <div className="glass-card p-6 text-center">
                    <CheckCircle className="mx-auto mb-3 h-10 w-10 text-emerald-400" />
                    <p className="text-sm font-medium text-cream">Merci pour votre témoignage !</p>
                    <p className="text-xs text-muted mt-1">Il sera examiné par le pasteur puis publié sur le site.</p>
                    <button onClick={() => { setTestimonySubmitted(false); void fetchPublishedTestimonies(); }} className="btn-ghost text-sm px-4 py-2 mt-4">
                      Partager un autre témoignage
                    </button>
                  </div>
                ) : showTestimonyForm ? (
                  <div className="glass-card p-5 space-y-4 border-evangile-600/15">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-muted">Catégorie</label>
                      <div className="flex flex-wrap gap-2">
                        {TESTIMONY_CATEGORIES.map(c => (
                          <button
                            key={c.val}
                            type="button"
                            onClick={() => setTestimonyCategory(c.val)}
                            className={`rounded-lg px-3 py-1.5 text-[11px] font-medium border transition-all ${
                              testimonyCategory === c.val
                                ? 'border-accent-400/50 bg-accent-400/10 text-accent-400'
                                : 'border-line text-muted hover:text-cream hover:border-white/20'
                            }`}
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <textarea
                      rows={4}
                      placeholder="Partagez ce que Dieu a fait dans votre vie..."
                      value={testimonyContent}
                      onChange={(e) => setTestimonyContent(e.target.value)}
                      className="w-full rounded-xl bg-white/5 border border-white/10 px-4 py-3 text-sm text-cream placeholder:text-muted/50 focus:outline-none focus:ring-2 focus:ring-accent-500/30 focus:border-accent-400/30 resize-none"
                    />
                    <label className="flex items-center gap-2 text-sm text-muted cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={testimonyAnonymous}
                        onChange={(e) => setTestimonyAnonymous(e.target.checked)}
                        className="h-4 w-4 rounded border-white/20 bg-white/5 text-accent-400 focus:ring-accent-500/30"
                      />
                      Publier anonymement
                    </label>
                    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
                      <button onClick={() => setShowTestimonyForm(false)} className="btn-ghost text-sm px-4 py-2 w-full sm:w-auto">Annuler</button>
                      <button
                        onClick={handleSubmitTestimony}
                        disabled={testimonySubmitting || !testimonyContent.trim()}
                        className="btn-gold px-5 py-2 text-sm flex items-center justify-center gap-2 w-full sm:w-auto disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Send className="h-4 w-4" />
                        {testimonySubmitting ? 'Envoi...' : 'Soumettre'}
                      </button>
                    </div>
                  </div>
                ) : publishedTestimonies.length === 0 ? (
                  <div className="glass-card flex flex-col items-center justify-center py-10 text-center">
                    <Quote className="mb-3 h-10 w-10 text-accent-400/30" />
                    <p className="text-muted text-sm mb-1">Aucun témoignage publié pour le moment</p>
                    <p className="text-xs text-muted/60">Partagez ce que Dieu a fait dans votre vie pour encourager l'église.</p>
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {publishedTestimonies.map((t: any) => {
                      const authorName = t.is_anonymous
                        ? 'Anonyme'
                        : (t.author?.full_name || 'Un membre de l’église');
                      const isMine = t.user_id === user?.id;
                      return (
                        <div key={t.id} className="glass-card flex flex-col p-5">
                          <div className="mb-3 flex items-start justify-between gap-3">
                            <span className="rounded-full border border-accent-400/20 bg-accent-400/10 px-2.5 py-1 text-[10px] font-medium text-accent-400">
                              {testimonyCategoryLabel(t.category)}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <div className="relative" data-share-menu>
                                <button
                                  type="button"
                                  onClick={() => setShareKey(shareKey === `testimony:${t.id}` ? null : `testimony:${t.id}`)}
                                  aria-label="Partager ce témoignage"
                                  className="flex h-7 w-7 items-center justify-center rounded-lg text-muted transition-colors hover:bg-white/5 hover:text-cream"
                                >
                                  <Share2 className="h-3.5 w-3.5" />
                                </button>
                                {shareKey === `testimony:${t.id}` && (
                                  <div className="absolute right-0 top-full z-20 mt-1 w-40 overflow-hidden rounded-xl border border-line bg-ink-950 shadow-2xl shadow-black/50">
                                    <button type="button" onClick={() => shareTestimony(t, 'whatsapp')} className="block w-full px-3 py-2 text-left text-xs text-cream hover:bg-white/5">WhatsApp</button>
                                    <button type="button" onClick={() => shareTestimony(t, 'copy')} className="block w-full px-3 py-2 text-left text-xs text-cream hover:bg-white/5">Copier le texte</button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>

                          <p className="flex-1 text-sm leading-relaxed text-cream/90 whitespace-pre-wrap line-clamp-5">{t.content}</p>

                          {t.admin_comment && (
                            <div className="mt-3 rounded-lg border border-accent-400/15 bg-accent-400/[0.04] px-3 py-2">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-accent-400/80">Mot du pasteur</p>
                              <p className="mt-1 text-xs text-cream/80">{t.admin_comment}</p>
                            </div>
                          )}

                          <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/5 pt-3">
                            <div className="flex min-w-0 items-center gap-2">
                              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500/15">
                                {!t.is_anonymous && t.author?.avatar_url ? (
                                  <img src={t.author.avatar_url} alt="" className="h-7 w-7 rounded-full object-cover" />
                                ) : (
                                  <Shield className="h-3.5 w-3.5 text-emerald-400" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="truncate text-[11px] font-medium text-cream">
                                  {authorName}{isMine && <span className="ml-1 text-muted">(vous)</span>}
                                </p>
                                <p className="text-[10px] text-muted/60">
                                  {new Date(t.published_at || t.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] text-emerald-400">
                              <CheckCircle className="h-3 w-3" />
                              <span>Publié</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </EvtReveal>

            {/* ═══════════════════════════════════════════════════════
               9. RECENT ACTIVITY
               ═══════════════════════════════════════════════════════ */}
            <EvtReveal delay={9}>
              <section id="recent-activity" className="mb-10">
                <div className="flex items-center gap-3 mb-5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/10">
                    <MessageSquare className="h-5 w-5 text-indigo-400" />
                  </div>
                  <h2 className="text-headline-md dash-title !font-extrabold text-cream">
                    Activité Récente
                  </h2>
                </div>

                {notifications.length === 0 ? (
                  <div className="glass-card flex flex-col items-center justify-center py-12 text-center">
                    <MessageSquare className="mb-3 h-10 w-10 text-muted/40" />
                    <p className="text-muted text-sm">
                      Aucune activité récente
                    </p>
                  </div>
                ) : (
                  <div className="glass-card p-5 sm:p-6">
                    <div className="relative">
                      {/* Timeline line */}
                      <div className="absolute left-[15px] top-2 bottom-2 w-px bg-accent-400/20" />

                      <div className="space-y-6">
                        {notifications.slice(0, 5).map((notif) => (
                          <div key={notif.id} className="relative flex gap-4">
                            {/* Dot */}
                            <div className="relative z-10 mt-1 flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-bg ring-2 ring-accent-500/30">
                              {notif.type === 'prayer' ? (
                                <Heart className="h-3.5 w-3.5 text-rose-400" />
                              ) : notif.type === 'visit' ? (
                                <MapPin className="h-3.5 w-3.5 text-amber-400" />
                              ) : notif.type === 'assignment' ? (
                                <CheckCircle className="h-3.5 w-3.5 text-emerald-400" />
                              ) : notif.type === 'alert' ? (
                                <Bell className="h-3.5 w-3.5 text-red-400" />
                              ) : (
                                <MessageSquare className="h-3.5 w-3.5 text-sky-400" />
                              )}
                            </div>

                            {/* Content */}
                            <div className="flex-1 min-w-0 pb-1">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <p className={`text-sm font-medium ${notif.is_read ? 'text-muted' : 'text-cream'}`}>
                                    {notif.title}
                                  </p>
                                  {notif.message && (
                                    <p className="mt-0.5 text-xs text-muted/80 line-clamp-2">
                                      {notif.message}
                                    </p>
                                  )}
                                </div>
                                {!notif.is_read && (
                                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-evangile-600" />
                                )}
                              </div>
                              <span className="mt-1 block text-[11px] text-muted/60">
                                {formatDate(notif.created_at).full}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </section>
            </EvtReveal>
          </div>
        </div>
      </main>

      <div className="footer-spacer" />
      <SiteFooter onNavigate={onNavigate} theme={colorMode} onToggleTheme={toggleColorMode} />
      <MobileNav onNavigate={onNavigate} active="dashboard" />

      {/* ── Role Request Modal ──────────────────────────────────── */}
      {showRoleRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setShowRoleRequest(false)}>
          <div className="glass rounded-2xl p-6 max-w-md w-full space-y-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-semibold text-cream">Demander un rôle</h3>
              <button onClick={() => setShowRoleRequest(false)} className="text-muted hover:text-cream"><X className="h-5 w-5" /></button>
            </div>
            <p className="text-xs text-muted">Soumettez votre demande. L'administrateur examinera votre profil et vous répondra.</p>
            <div>
              <label className="text-sm font-medium text-cream mb-1.5 block">Rôle souhaité *</label>
              <select value={roleRequestForm.requested_role} onChange={e => setRoleRequestForm({...roleRequestForm, requested_role: e.target.value})} className="w-full px-4 py-3 rounded-xl bg-white/5 border border-line text-cream text-sm outline-none focus:border-accent-400/50 transition appearance-none cursor-pointer">
                <option value="" className="bg-bg text-muted">— Choisir —</option>
                <option value="member" className="bg-bg text-cream">Devenir membre</option>
                <option value="servant" className="bg-bg text-cream">Serviteur</option>
                <option value="chief" className="bg-bg text-cream">Chef de département</option>
              </select>
            </div>
            <div>
              <label className="text-sm font-medium text-cream mb-1.5 block">Pourquoi souhaitez-vous ce rôle ?</label>
              <textarea value={roleRequestForm.motivation} onChange={e => setRoleRequestForm({...roleRequestForm, motivation: e.target.value})} className="w-full px-4 py-3 rounded-xl bg-white/5 border border-line text-cream text-sm outline-none focus:border-accent-400/50 transition min-h-[100px] resize-y" placeholder="Décrivez votre appel et votre engagement..." />
            </div>
            <div className="flex gap-3 justify-end">
              <button onClick={() => setShowRoleRequest(false)} className="btn-ghost text-sm px-4 py-2">Annuler</button>
              <button onClick={handleRoleRequestSubmit} disabled={roleRequestSubmitting || !roleRequestForm.requested_role} className="btn-gold px-5 py-2 text-sm disabled:opacity-50">Envoyer la demande</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}