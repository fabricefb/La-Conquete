import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { useAuth } from '../../../contexts/AuthContext';
import { getFullRoleLabel } from '../../../lib/permissions';
import { tabsForProfile, serviceSpaceLabel } from '../../../lib/adminAccess';
import { SecretariatCommunications } from '../../dashboard/SecretariatCommunications';
import { CommunicationSubmissionsPanel } from '../CommunicationSubmissionsPanel';
import {
  Users, Clock, Calendar, Building2, ChevronRight, LayoutDashboard,
  UserCheck, Megaphone, Heart, ClipboardList, Shield, MessageSquare,
  MonitorPlay, Bell,
} from '../../../lib/icons';
import type { AdminTab } from '../../../types';
import type { Page } from '../../../lib/navigation';

interface MyDepartment {
  id: string;
  name: string;
  accent_color: string | null;
  role_in_dept: string;
}

interface MyCreneau {
  id: string;
  title: string;
  date: string;
  start_time: string;
  end_time: string | null;
  location: string | null;
  status: string;
  target_department_id: string | null;
}

const TAB_LABELS: Partial<Record<AdminTab, { label: string; Icon: typeof Users }>> = {
  dashboard: { label: 'Tableau de bord', Icon: LayoutDashboard },
  departments: { label: 'Départements', Icon: Building2 },
  creneaux: { label: 'Créneaux', Icon: Clock },
  events: { label: 'Événements', Icon: Calendar },
  assignments: { label: 'Affectations', Icon: UserCheck },
  media_communication: { label: 'Planification culte', Icon: MonitorPlay },
  communiques: { label: 'Communiqués', Icon: Megaphone },
  annonces: { label: 'Annonces', Icon: Bell },
  ministries: { label: 'Ministères', Icon: Users },
  messages: { label: 'Messages', Icon: MessageSquare },
  alerts: { label: 'Alertes & visites', Icon: Shield },
  pipeline: { label: 'Pipeline âmes', Icon: Heart },
  onboarding: { label: 'Onboarding', Icon: ClipboardList },
  protocol: { label: 'Protocole', Icon: UserCheck },
  evangelism: { label: 'Évangélisation', Icon: Heart },
  testimonials: { label: 'Témoignages', Icon: MessageSquare },
  emissions: { label: 'Émissions', Icon: MonitorPlay },
};

const QUICK_ORDER: AdminTab[] = [
  'departments', 'creneaux', 'media_communication', 'assignments',
  'communiques', 'events', 'annonces', 'messages', 'alerts',
  'ministries', 'pipeline', 'onboarding', 'protocol', 'evangelism',
  'testimonials', 'emissions', 'dashboard',
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatDay(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('fr-FR', {
    weekday: 'short', day: 'numeric', month: 'short',
  });
}

interface MySpaceTabProps {
  onTabChange: (tab: AdminTab) => void;
  onNavigate: (page: Page) => void;
}

/**
 * Panneau personnel des rôles de service : leur place dans l'église
 * (départements, créneaux) et les communiqués qui les concernent,
 * à côté des outils de gestion de la barre latérale.
 */
export function MySpaceTab({ onTabChange, onNavigate }: MySpaceTabProps) {
  const { user, profile } = useAuth();
  const [departments, setDepartments] = useState<MyDepartment[]>([]);
  const [creneaux, setCreneaux] = useState<MyCreneau[]>([]);
  const [loading, setLoading] = useState(true);

  const ledDepartments = useMemo(
    () => departments.filter((d) => d.role_in_dept === 'leader'),
    [departments],
  );
  const allowedTabs = useMemo(
    () => tabsForProfile(profile, ledDepartments),
    [profile, ledDepartments],
  );
  const quickTabs = useMemo(
    () => QUICK_ORDER.filter((tab) => allowedTabs.has(tab) && tab !== 'my_space'),
    [allowedTabs],
  );
  const canOpenDepartments = allowedTabs.has('departments');

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    (async () => {
      const [membershipsRes, deptsRes, creneauxRes] = await Promise.all([
        supabase
          .from('department_members')
          .select('department_id,role_in_dept')
          .eq('user_id', user.id)
          .eq('is_active', true),
        supabase.from('departments').select('id,name,accent_color,leader_id').eq('is_active', true),
        supabase
          .from('creneaux')
          .select('id,title,date,start_time,end_time,location,status,target_department_id')
          .gte('date', todayIso())
          .neq('status', 'annule')
          .order('date')
          .order('start_time')
          .limit(30),
      ]);

      if (cancelled) return;

      const deptMap = new Map(
        ((deptsRes.data ?? []) as { id: string; name: string; accent_color: string | null; leader_id: string | null }[])
          .map((d) => [d.id, d]),
      );
      const mine = ((membershipsRes.data ?? []) as { department_id: string; role_in_dept: string }[])
        .map((m) => {
          const dept = deptMap.get(m.department_id);
          if (!dept) return null;
          /* Le chef est référencé par departments.leader_id ; le rôle « leader »
             dans department_members reste accepté en complément. */
          const isLeader = m.role_in_dept === 'leader' || dept.leader_id === user.id;
          return {
            id: dept.id,
            name: dept.name,
            accent_color: dept.accent_color,
            role_in_dept: isLeader ? 'leader' : m.role_in_dept,
          };
        })
        .filter((d): d is MyDepartment => d !== null);

      const myDeptIds = new Set(mine.map((d) => d.id));
      const visibleCreneaux = ((creneauxRes.data ?? []) as MyCreneau[])
        .filter((c) => !c.target_department_id || myDeptIds.has(c.target_department_id))
        .slice(0, 6);

      setDepartments(mine);
      setCreneaux(visibleCreneaux);
      setLoading(false);
    })();

    return () => { cancelled = true; };
  }, [user]);

  const displayName = profile?.full_name || profile?.email || 'Membre';
  const initial = displayName.charAt(0).toUpperCase();
  const spaceLabel = serviceSpaceLabel(profile, false);

  return (
    <div className="space-y-6">
      {/* En-tête personnel */}
      <div className="flex flex-col gap-4 border border-line border-l-2 border-l-evangile-600 bg-bg-card px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center bg-accent-400/15 font-hero text-lg text-accent-400">
            {initial}
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-muted">
              {spaceLabel}
            </p>
            <h2 className="truncate font-hero text-2xl uppercase leading-none tracking-[0.04em] text-cream">
              {displayName}
            </h2>
            <p className="mt-1 text-xs text-muted">{getFullRoleLabel(profile)}</p>
          </div>
        </div>
        <button
          onClick={() => onNavigate('dashboard')}
          className="btn-ghost shrink-0 px-3 py-2 text-[10px] uppercase tracking-[0.14em]"
        >
          Mon espace membre
          <ChevronRight className="h-3 w-3" />
        </button>
      </div>

      {/* Outils de service */}
      <section>
        <div className="mb-2 flex items-center gap-2">
          <span className="h-1.5 w-1.5 bg-evangile-600" />
          <h3 className="text-[10px] font-semibold uppercase tracking-[0.26em] text-muted">
            Mes outils de service
          </h3>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {quickTabs.map((tab) => {
            const meta = TAB_LABELS[tab];
            if (!meta) return null;
            return (
              <button
                key={tab}
                onClick={() => onTabChange(tab)}
                className="group flex items-center gap-2.5 border border-line bg-white/[0.02] px-3 py-3 text-left transition-colors hover:border-evangile-600/50 hover:bg-white/[0.04]"
              >
                <meta.Icon className="h-4 w-4 shrink-0 text-muted transition-colors group-hover:text-[rgb(var(--accent-red-rgb))]" />
                <span className="truncate text-[13px] font-medium text-cream">{meta.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Vie d'église : départements + créneaux */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="border border-line bg-bg-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-accent-400" />
              <h3 className="text-sm font-semibold text-cream">Mes départements</h3>
            </div>
            <span className="text-[11px] text-muted">{departments.length}</span>
          </div>
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 2 }).map((_, i) => (
                <div key={i} className="h-12 animate-pulse bg-white/5" />
              ))}
            </div>
          ) : departments.length === 0 ? (
            <p className="text-xs leading-relaxed text-muted">
              {canOpenDepartments
                ? 'Aucun département pour l’instant. Ouvrez « Départements » pour rejoindre un service.'
                : 'Aucun département pour l’instant.'}
            </p>
          ) : (
            <ul className="divide-y divide-line/60">
              {departments.map((dept) => (
                <li key={dept.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-cream">{dept.name}</p>
                    <p className="text-[11px] text-muted">
                      {dept.role_in_dept === 'leader' ? 'Chef de département' : 'Membre'}
                    </p>
                  </div>
                  {canOpenDepartments && (
                    <button
                      onClick={() => onTabChange('departments')}
                      className="shrink-0 text-[10px] uppercase tracking-[0.14em] text-muted transition-colors hover:text-accent-400"
                    >
                      Ouvrir
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="border border-line bg-bg-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-accent-400" />
              <h3 className="text-sm font-semibold text-cream">Mes prochains créneaux</h3>
            </div>
            <span className="text-[11px] text-muted">{creneaux.length}</span>
          </div>
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 2 }).map((_, i) => (
                <div key={i} className="h-12 animate-pulse bg-white/5" />
              ))}
            </div>
          ) : creneaux.length === 0 ? (
            <p className="text-xs leading-relaxed text-muted">
              Aucun créneau à venir pour votre département. Vous pouvez en créer
              depuis « Créneaux ».
            </p>
          ) : (
            <ul className="divide-y divide-line/60">
              {creneaux.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-cream">{c.title}</p>
                    <p className="text-[11px] text-muted">
                      {formatDay(c.date)} · {c.start_time.slice(0, 5)}
                      {c.end_time ? ` – ${c.end_time.slice(0, 5)}` : ''}
                      {c.location ? ` · ${c.location}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 border border-line px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.16em] text-muted">
                    {c.status === 'ouvert' ? 'Ouvert' : c.status === 'en_cours' ? 'En cours' : c.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Proposer un communiqué (validé par le secrétariat ou le pasteur) */}
      <CommunicationSubmissionsPanel />

      {/* Communiqués qui me concernent */}
      <SecretariatCommunications />
    </div>
  );
}
