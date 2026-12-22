import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isBeyondPublicWindow } from './archive';
import { isMissingRpc } from './rpcErrors';
import {
  LocalQuery,
  isLocalBackendAvailable,
  shouldUseLocalBackend,
  isLocalAdminSession,
  enableLocalAdminSession,
  disableLocalAdminSession,
  localAdminUser,
  localChannel,
  localPublicUrl,
  onLocalAuthChange,
  rememberLocalPublicPath,
  uploadLocalFile,
} from './localBackend';
import type {
  Location,
  ChurchEvent,
  SiteSetting,
  PageContent,
  Ministry,
  MediaItem,
  Testimonial,
  SiteArticle,
  ContactMessage,
  ThemeSettings,
  UserProfile,
  Department,
  Position,
  Pastor,
  Converti,
  ConvertiPipelineStage,
  ConvertiTimeline,
  EventAssignment,
  EventMinute,
  CelluleMaison,
  ZoneEvangelisation,
  PrayerRequest,
  PrayerRequestStatus,
  PrayerRequestVisibility,
  CommunicationMessage,
  MediaLibraryItem,
  NewsletterSubscriber,
  MissionReport,
  MissionFinance,
  ImpactCounter,
  PastoralAlert,
  PastorSchedule,
  VisitRequest,
  SpiritualAssessment,
  NotificationItem,
  InventoryItem,
  InventoryReservation,
} from '../types';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const isCloudConfigured = !!(SUPABASE_URL && SUPABASE_ANON_KEY);

/* En développement, le site fonctionne aussi sans Supabase : un back-office
   local (plugin Vite) stocke les contenus dans `.local-admin/`. Cette
   disponibilité n'existe que sur localhost, jamais en production. */
export const isSupabaseConfigured = isCloudConfigured || isLocalBackendAvailable();

/* Sur une connexion faible — ou quand le backend est injoignable — on ne
   laisse pas chaque composant relancer sa requête : une seule tentative,
   puis un court disjoncteur pour le reste de la session. */
const REQUEST_TIMEOUT_MS = 4_000;
const BACKEND_COOLDOWN_MS = 60_000;
let backendUnavailableUntil = 0;

function unavailableResponse(): Response {
  return new Response(JSON.stringify({ message: 'Service momentanément indisponible.' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' },
  });
}

const resilientFetch: typeof fetch = (input, init) => {
  if (!isCloudConfigured || Date.now() < backendUnavailableUntil) {
    return Promise.resolve(unavailableResponse());
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const callerSignal = init?.signal;
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else callerSignal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  return fetch(input, { ...init, signal: controller.signal })
    .catch((error) => {
      backendUnavailableUntil = Date.now() + BACKEND_COOLDOWN_MS;
      throw error;
    })
    .finally(() => clearTimeout(timer));
};

const cloudClient = createClient(
  SUPABASE_URL || 'https://placeholder.supabase.co',
  SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBsYWNlaG9sZGVyIiwicm9sZSI6ImFub24iLCJpYXQiOjE2NDYzNjEwMTMsImV4cCI6MTk2MTkzNzAxM30.placeholder',
  isCloudConfigured
    ? { global: { fetch: resilientFetch } }
    : {
        global: { fetch: resilientFetch },
        auth: { persistSession: false, autoRefreshToken: false },
      },
);

// ─── Session locale ─────────────────────────────────────────────

function localSession() {
  if (!isLocalAdminSession()) return null;
  const user = localAdminUser();
  return {
    access_token: 'local-admin',
    refresh_token: 'local-admin',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user,
  };
}

const localActive = () => shouldUseLocalBackend() && isLocalAdminSession();

/* Façade : la même API que Supabase, mais les requêtes sont servies par le
   backend local quand il est actif. Le reste de l'application n'a donc rien
   à changer, et la production continue d'utiliser Supabase. */
const facade = {
  from(table: string) {
    if (shouldUseLocalBackend()) return new LocalQuery(table);
    return cloudClient.from(table);
  },

  auth: {
    async getSession() {
      if (localActive()) return { data: { session: localSession() }, error: null };
      return cloudClient.auth.getSession();
    },
    async getUser(userId?: string) {
      if (localActive()) return { data: { user: localAdminUser() }, error: null };
      return cloudClient.auth.getUser(userId);
    },
    async signInWithPassword(credentials: { email: string; password: string }) {
      if (!isLocalBackendAvailable()) return cloudClient.auth.signInWithPassword(credentials);
      if (!credentials.email?.trim() || !credentials.password?.trim()) {
        return {
          data: { user: null, session: null },
          error: { name: 'AuthError', message: 'Renseignez un identifiant et un mot de passe.' },
        };
      }
      enableLocalAdminSession();
      return { data: { user: localAdminUser(), session: localSession() }, error: null };
    },
    async signUp(credentials: { email: string; password: string; options?: unknown }) {
      if (!isLocalBackendAvailable()) return cloudClient.auth.signUp(credentials as never);
      enableLocalAdminSession();
      return { data: { user: localAdminUser(), session: localSession() }, error: null };
    },
    async signInWithOAuth(credentials: { provider: string; options?: unknown }) {
      if (isLocalBackendAvailable()) {
        return {
          data: { provider: credentials.provider, url: null },
          error: {
            name: 'AuthError',
            message: `La connexion ${credentials.provider === 'facebook' ? 'Facebook' : 'Google'} n'est disponible qu'en ligne.`,
          },
        };
      }
      return cloudClient.auth.signInWithOAuth(credentials as never);
    },
    async updateUser(attributes: { password?: string; email?: string; data?: Record<string, unknown> }) {
      /* Oublié dans la façade : `supabase.auth.updateUser` valait undefined et
         levait « n'est pas une fonction » à chaque changement de mot de passe. */
      if (localActive()) {
        return {
          data: { user: null },
          error: { name: 'AuthError', message: "La modification du mot de passe nécessite un compte en ligne." },
        };
      }
      return cloudClient.auth.updateUser(attributes as never);
    },
    async signOut() {
      if (localActive()) {
        disableLocalAdminSession();
        return { error: null };
      }
      return cloudClient.auth.signOut();
    },
    onAuthStateChange(callback: (event: string, session: unknown) => void) {
      if (!isLocalBackendAvailable()) {
        return cloudClient.auth.onAuthStateChange(callback as never);
      }
      const stopLocal = onLocalAuthChange((event, user) => {
        callback(event, user ? localSession() : null);
      });
      return { data: { subscription: { unsubscribe: () => stopLocal() } } };
    },
    async resetPasswordForEmail(email: string, options?: unknown) {
      if (isLocalBackendAvailable()) {
        return {
          data: {},
          error: { name: 'AuthError', message: "Indisponible en mode local : aucun email n'est envoyé." },
        };
      }
      return cloudClient.auth.resetPasswordForEmail(email, options as never);
    },
  },

  storage: {
    from(bucket: string) {
      return {
        async upload(path: string, file: unknown, options?: unknown) {
          if (shouldUseLocalBackend()) {
            const payload = typeof FormData !== 'undefined' && file instanceof FormData
              ? file.get('file')
              : file;
            if (!(payload instanceof File)) {
              return { data: null, error: { message: 'Fichier invalide.' } };
            }
            const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : 'images';
            const url = await uploadLocalFile(payload, folder || 'images');
            rememberLocalPublicPath(path, url);
            return { data: { path, id: path, fullPath: path }, error: null };
          }
          return cloudClient.storage.from(bucket).upload(path, file as File, options as never);
        },
        getPublicUrl(path: string) {
          if (shouldUseLocalBackend()) return { data: { publicUrl: localPublicUrl(path) } };
          return cloudClient.storage.from(bucket).getPublicUrl(path);
        },
        async remove(paths: string[]) {
          if (shouldUseLocalBackend()) return { data: [], error: null };
          return cloudClient.storage.from(bucket).remove(paths);
        },
      };
    },
  },

  channel(name: string) {
    if (shouldUseLocalBackend()) return localChannel();
    return cloudClient.channel(name);
  },
  removeChannel(channel: unknown) {
    if ((channel as { __local?: boolean } | null)?.__local) return Promise.resolve('ok');
    return cloudClient.removeChannel(channel as never);
  },
  async rpc(fn: string, args?: Record<string, unknown>) {
    if (shouldUseLocalBackend()) {
      return {
        data: null,
        error: { message: `Fonction « ${fn} » indisponible en mode local.`, code: 'LOCAL_RPC' },
        status: 400,
        statusText: 'Bad Request',
      };
    }
    return cloudClient.rpc(fn, args);
  },
};

export const supabase = facade as unknown as SupabaseClient;

if (!isCloudConfigured && !isLocalBackendAvailable()) {
  console.warn(
    '[supabase] VITE_SUPABASE_URL et/ou VITE_SUPABASE_ANON_KEY ne sont pas definis. ' +
    'Toutes les requetes Supabase echoueront. ' +
    "Verifiez les variables d'environnement dans Cloudflare Pages > Settings > Environment variables."
  );
}


// ─── Re-export all types from a single import point ──────────────
export type {
  Location,
  ChurchEvent,
  SiteSetting,
  PageContent,
  Ministry,
  MediaItem,
  Testimonial,
  SiteArticle,
  ContactMessage,
  ThemeSettings,
  UserProfile,
  Department,
  Position,
  Pastor,
};

// ─── Generic fetcher ─────────────────────────────────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchTable<T>(
  table: string,
  query?: (q: any) => any,
): Promise<T[]>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchTable<T>(
  query: any,
): Promise<T[]>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchTable<T>(
  tableOrQuery: string | any,
  query?: (q: any) => any,
): Promise<T[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let builder: any;
  if (typeof tableOrQuery === 'string') {
    builder = supabase.from(tableOrQuery).select('*');
    if (query) {
      builder = query(builder);
    }
  } else {
    builder = tableOrQuery;
  }
  const { data, error } = await builder;
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}

// ─── Tolérance au schéma : la base peut être en retard sur le code ────
/* Quand une colonne n'existe pas encore côté base (migration pas encore
   exécutée), l'insertion échoue avec 42703 / PGRST204. On retire la
   colonne fautive et on réessaie : le formulaire public ne casse jamais. */
function missingColumn(err: { message?: string; code?: string } | null | undefined): string | null {
  const msg = err?.message ?? '';
  if (!msg) return null;
  const col = msg.match(/'([a-zA-Z_]+)' column/)?.[1]          // PGRST204 (schema cache)
    ?? msg.match(/column "?([a-zA-Z_]+)"? of relation/)?.[1];  // 42703 (Postgres)
  return col ?? null;
}

export async function lenientInsert(
  table: string,
  payload: Record<string, unknown>,
): Promise<{ error: string | null; dropped: string[] }> {
  const row = { ...payload };
  const dropped: string[] = [];
  for (let attempt = 0; attempt < 8; attempt++) {
    const { error } = await supabase.from(table).insert(row);
    if (!error) return { error: null, dropped };
    const col = missingColumn(error);
    if (!col || !(col in row)) return { error: error.message || 'Envoi impossible', dropped };
    delete row[col];
    dropped.push(col);
  }
  return { error: 'Envoi impossible après plusieurs tentatives', dropped };
}

async function lenientUpdate(
  table: string,
  id: string,
  payload: Record<string, unknown>,
): Promise<{ error: { message: string } | null }> {
  const row = { ...payload };
  for (let attempt = 0; attempt < 8; attempt++) {
    const { error } = await supabase.from(table).update(row).eq('id', id);
    if (!error) return { error: null };
    const col = missingColumn(error);
    if (!col || !(col in row)) return { error: { message: error.message || 'Mise à jour impossible' } };
    delete row[col];
  }
  return { error: { message: 'Mise à jour impossible après plusieurs tentatives' } };
}

// ─── Fetch helpers typed per table ───────────────────────────────
export const db = {
  // Settings
  async getSettings(): Promise<SiteSetting[]> {
    return fetchTable<SiteSetting>('site_settings', (q) => q.order('sort_order'));
  },
  async getSetting(key: string): Promise<string> {
    const { data } = await supabase.from('site_settings').select('value').eq('key', key).maybeSingle();
    return data?.value ?? '';
  },
  async upsertSetting(key: string, value: string): Promise<void> {
    const { error } = await supabase
      .from('site_settings')
      .upsert(
        { key, value, type: 'text', category: 'general', label: key, sort_order: 999, updated_at: new Date().toISOString() },
        { onConflict: 'key' },
      );
    if (error) throw new Error(error.message);
  },

  // Page contents
  async getPageContents(page: string): Promise<PageContent[]> {
    const { data, error } = await supabase
      .from('page_contents')
      .select('*')
      .eq('page', page)
      .order('sort_order');
    if (error) throw new Error(error.message);
    return (data ?? []) as PageContent[];
  },
  async getAllPageContents(): Promise<PageContent[]> {
    return fetchTable<PageContent>('page_contents', (q) => q.order('page, sort_order'));
  },

  // Locations
  async getActiveLocations(): Promise<Location[]> {
    const { data, error } = await supabase
      .from('locations')
      .select('*')
      .eq('is_active', true)
      .order('sort_order');
    if (error) throw new Error(error.message);
    return (data ?? []) as Location[];
  },
  async getAllLocations(): Promise<Location[]> {
    return fetchTable<Location>('locations', (q) => q.order('sort_order'));
  },

  // Events
  async getEvents(): Promise<ChurchEvent[]> {
    return fetchTable<ChurchEvent>('events', (q) => q.order('event_date'));
  },

  // Ministries
  async getActiveMinistries(): Promise<Ministry[]> {
    const { data, error } = await supabase
      .from('ministries')
      .select('*')
      .eq('is_active', true)
      .order('sort_order');
    if (error) throw new Error(error.message);
    return (data ?? []) as Ministry[];
  },
  async getAllMinistries(): Promise<Ministry[]> {
    return fetchTable<Ministry>('ministries', (q) => q.order('sort_order'));
  },

  // Media
  async getActiveMedia(category?: string): Promise<MediaItem[]> {
    let query = supabase
      .from('media_items')
      .select('*')
      .eq('is_active', true)
      .order('sort_order');
    if (category && category !== 'Tous') {
      query = query.eq('category', category);
    }
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return (data ?? []) as MediaItem[];
  },
  async getAllMedia(): Promise<MediaItem[]> {
    return fetchTable<MediaItem>('media_items', (q) => q.order('sort_order'));
  },

  // Testimonials
  async getActiveTestimonials(): Promise<Testimonial[]> {
    const { data, error } = await supabase
      .from('testimonials')
      .select('*')
      .eq('is_active', true)
      .order('sort_order');
    if (error) throw new Error(error.message);
    /* Les témoignages sortis de la fenêtre publique restent au back-office. */
    return ((data ?? []) as Testimonial[]).filter((t) => !isBeyondPublicWindow(t.created_at));
  },
  async getAllTestimonials(): Promise<Testimonial[]> {
    return fetchTable<Testimonial>('testimonials', (q) => q.order('sort_order'));
  },

  // Articles / actualités
  async getPublishedArticles(): Promise<SiteArticle[]> {
    const { data, error } = await supabase
      .from('articles')
      .select('*')
      .eq('is_published', true)
      .order('published_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as SiteArticle[];
  },

  // Contact messages
  async getMessages(): Promise<ContactMessage[]> {
    return fetchTable<ContactMessage>('contact_messages', (q) => q.order('created_at', { ascending: false }));
  },

  // Theme
  async getThemeSettings(): Promise<ThemeSettings | null> {
    const { data, error } = await supabase.from('theme_settings').select('*').eq('id', 1).maybeSingle();
    if (error) return null;
    return data as ThemeSettings;
  },
  async updateThemeSettings(settings: Partial<ThemeSettings>): Promise<void> {
    const { error } = await supabase
      .from('theme_settings')
      .upsert({ ...settings, id: 1, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
  },

  // Profile
  async getProfile(userId: string): Promise<UserProfile | null> {
    const { data, error } = await supabase.from('user_profiles').select('*').eq('id', userId).single();
    if (error) return null;
    return data as UserProfile;
  },
  async isAdmin(userId: string): Promise<boolean> {
    const profile = await db.getProfile(userId);
    return profile?.is_admin ?? false;
  },

  // Contact form submission
  async submitContactMessage(name: string, phone: string, email: string | null, visitorType: string | null, subject: string, message: string): Promise<void> {
    // 1. RPC validée côté serveur (après migration 20261214000000).
    const { error: rpcError } = await supabase.rpc('submit_contact_message', {
      p_name: name,
      p_phone: phone,
      p_email: email?.trim() || '',
      p_visitor_type: visitorType || null,
      p_subject: subject,
      p_message: message,
    });
    if (!rpcError) return;
    if (!isMissingRpc(rpcError)) throw new Error(rpcError.message || "L'envoi a échoué.");

    // 2. Repli transitoire (migration non appliquée / backend local).
    const payload: Record<string, unknown> = {
      name, email: email?.trim() || '', subject, message,
      phone, visitor_type: visitorType || null,
      status: 'nouveau',
      created_at: new Date().toISOString(),
    };
    let result = await lenientInsert('contact_messages', payload);
    /* Colonne phone absente (base en retard) : le numéro passe dans le
       message pour ne rien perdre. */
    if (result.dropped.includes('phone')) {
      const merged = phone.trim()
        ? `Téléphone : ${phone.trim()}\n\n${message}`
        : message;
      result = await lenientInsert('contact_messages', { name, email: email?.trim() || '', subject, message: merged });
    }
    if (result.error) throw new Error(result.error);
  },

  // ── ERP: Departments ──────────────────────────────────────────
  async getActiveDepartments(): Promise<Department[]> {
    const { data, error } = await supabase
      .from('departments').select('*').eq('is_active', true).order('sort_order');
    if (error) throw new Error(error.message);
    return (data ?? []) as Department[];
  },
  async getDepartmentPositions(departmentId: string): Promise<Position[]> {
    const { data, error } = await supabase
      .from('positions').select('*').eq('department_id', departmentId).eq('is_active', true).order('sort_order');
    if (error) throw new Error(error.message);
    return (data ?? []) as Position[];
  },

  // ── ERP: Onboarding ───────────────────────────────────────────
  async completeOnboarding(): Promise<void> {
    const userId = (await supabase.auth.getUser()).data.user?.id;
    if (!userId) return;

    // Stratégie 1 : tentative normale avec onboarding_completed
    const { error: err1 } = await supabase
      .from('user_profiles')
      .update({ onboarding_completed: true, updated_at: new Date().toISOString() })
      .eq('id', userId);

    if (!err1) {
      // Succès → also set localStorage as safety net
      localStorage.setItem('lc_onboarding_done', userId);
      return;
    }

    // Stratégie 2 : colonne manquante → essayer juste updated_at
    if (err1.message.includes('does not exist') || err1.code === '42703') {
      console.warn('Colonne onboarding_completed absente, fallback…');
      const { error: err2 } = await supabase
        .from('user_profiles')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', userId);

      // Même si err2 échoue, on débloque l'utilisateur via localStorage
      localStorage.setItem('lc_onboarding_done', userId);
      if (err2) console.warn('Fallback onboarding aussi échoué, débloqué via localStorage');
      return;
    }

    // Autre erreur → quand même débloquer via localStorage
    localStorage.setItem('lc_onboarding_done', userId);
    console.warn('completeOnboarding erreur, débloqué via localStorage:', err1.message);
  },
  async updateProfile(updates: Partial<{ full_name: string; phone: string; address: string; gender: string; birth_date: string }>): Promise<void> {
    const user = (await supabase.auth.getUser()).data.user;
    if (!user) throw new Error('Vous devez être connecté pour modifier votre profil.');
    const { error } = await supabase
      .from('user_profiles').update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', user.id);
    if (error) throw new Error(error.message);
  },
  async requestRoleUpgrade(requestedRole: string, departmentId?: string, positionId?: string, motivation?: string): Promise<void> {
    const user = (await supabase.auth.getUser()).data.user;
    if (!user) throw new Error('Vous devez être connecté.');
    const { error } = await supabase
      .from('role_requests').insert({
        user_id: user.id,
        requested_role: requestedRole,
        department_id: departmentId || null,
        position_id: positionId || null,
        motivation: motivation || '',
      });
    if (error) throw new Error(error.message);
  },
  async joinDepartment(departmentId: string, positionId?: string): Promise<void> {
    const user = (await supabase.auth.getUser()).data.user;
    if (!user) throw new Error('Vous devez être connecté.');
    // Use department_requests instead of direct membership
    const { error } = await supabase
      .from('department_requests').upsert({
        user_id: user.id,
        department_id: departmentId,
        position_id: positionId || null,
        status: 'en_attente',
        message: 'Demande de rejoindre le département',
      }, { onConflict: 'user_id,department_id' });
    if (error) throw new Error(error.message);
  },

  // ── ERP: Prayer Requests ──────────────────────────────────────
  async submitPrayerRequest(content: string, isAnonymous: boolean, isConfidential: boolean): Promise<void> {
    const user = (await supabase.auth.getUser()).data.user;
    if (!user && !isAnonymous) throw new Error('Vous devez être connecté pour soumettre une demande de prière.');
    const authorName = isAnonymous
      ? 'Anonyme'
      : (user!.user_metadata?.full_name || user!.email || 'Anonyme');
    const { error } = await lenientInsert('prayer_requests', {
      user_id: isAnonymous ? null : user!.id,
      author_name: authorName,
      content,
      is_anonymous: isAnonymous,
      is_confidential: isConfidential,
    });
    if (error) throw new Error(error);
  },

  /* Formulaires publics (page d'accueil) : prière et témoignage passent
     d'abord par la modération — visibilité par défaut « privée » et statut
     « en attente », puis l'équipe publie depuis le back-office. */
  async submitPublicPrayerRequest(input: { name: string; content: string; isAnonymous: boolean }): Promise<void> {
    // RPC validée : impose visibilité privée + statut « received » côté serveur.
    const { error: rpcError } = await supabase.rpc('submit_public_prayer_request', {
      p_name: input.name,
      p_content: input.content,
      p_is_anonymous: input.isAnonymous,
    });
    if (!rpcError) return;
    if (!isMissingRpc(rpcError)) throw new Error(rpcError.message || "L'envoi a échoué.");

    // Repli transitoire (migration non appliquée / backend local).
    const user = (await supabase.auth.getUser()).data.user;
    const { error } = await lenientInsert('prayer_requests', {
      user_id: input.isAnonymous ? null : user?.id ?? null,
      author_name: input.isAnonymous ? 'Anonyme' : (input.name.trim() || user?.user_metadata?.full_name || 'Anonyme'),
      content: input.content.trim(),
      is_anonymous: input.isAnonymous,
      is_confidential: false,
      status: 'received',
      visibility: 'privee',
    });
    if (error) throw new Error(error);
  },

  async submitPublicTestimony(input: { name: string; content: string; isAnonymous: boolean }): Promise<void> {
    // RPC validée : impose statut « pending » + inactif jusqu'à modération.
    const { error: rpcError } = await supabase.rpc('submit_public_testimony', {
      p_name: input.name,
      p_content: input.content,
      p_is_anonymous: input.isAnonymous,
    });
    if (!rpcError) return;
    if (!isMissingRpc(rpcError)) throw new Error(rpcError.message || "L'envoi a échoué.");

    // Repli transitoire (migration non appliquée / backend local).
    const user = (await supabase.auth.getUser()).data.user;
    const { error } = await lenientInsert('testimonials', {
      author_name: input.isAnonymous ? 'Anonyme' : (input.name.trim() || user?.user_metadata?.full_name || 'Anonyme'),
      content: input.content.trim(),
      status: 'pending',
      is_active: false,
      is_anonymous: input.isAnonymous,
      author_id: input.isAnonymous ? null : user?.id ?? null,
    });
    if (error) throw new Error(error);
  },

  // ── Pastors ──────────────────────────────────────────────────
  async getActivePastors(): Promise<Pastor[]> {
    const { data, error } = await supabase
      .from('pastors').select('*').eq('is_active', true).order('sort_order');
    if (error) throw new Error(error.message);
    return (data ?? []) as Pastor[];
  },
  async getAllPastors(): Promise<Pastor[]> {
    return fetchTable<Pastor>('pastors', (q) => q.order('sort_order'));
  },

  // ── CRM: Convertis Pipeline ────────────────────────────────────
  async getConvertis(stage?: ConvertiPipelineStage, evangelistId?: string): Promise<Converti[]> {
    let query = supabase.from('convertis').select('*').order('pipeline_updated_at', { ascending: false });
    if (stage) query = query.eq('pipeline_stage', stage);
    if (evangelistId) query = query.eq('evangelist_id', evangelistId);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return (data ?? []) as Converti[];
  },
  async upsertConverti(data: Partial<Converti> & { first_name: string; last_name: string }): Promise<Converti> {
    const { data: result, error } = await supabase
      .from('convertis')
      .upsert({ ...data, updated_at: new Date().toISOString() }, { onConflict: 'id' })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return result as Converti;
  },
  async advanceConvertiStage(id: string, stage: ConvertiPipelineStage, notes: string, doneBy: string): Promise<void> {
    const { error } = await supabase
      .from('convertis')
      .update({ pipeline_stage: stage, pipeline_updated_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(error.message);
    // Insert timeline entry
    await supabase.from('converti_timeline').insert({
      converti_id: id,
      stage_to: stage,
      action: `Avancé à: ${stage}`,
      notes,
      done_by: doneBy,
    });
  },
  async getConvertiTimeline(convertiId: string): Promise<ConvertiTimeline[]> {
    const { data, error } = await supabase
      .from('converti_timeline')
      .select('*')
      .eq('converti_id', convertiId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as ConvertiTimeline[];
  },

  // ═══════════════════════════════════════════════
  // MODULE 1 — Programs & Events Operations
  // ═══════════════════════════════════════════════

  getEventAssignments(eventId?: string) {
    let q = supabase.from('event_assignments').select('*').order('created_at', { ascending: false });
    if (eventId) q = q.eq('event_id', eventId);
    return fetchTable<EventAssignment>(q);
  },

  upsertEventAssignment(data: Partial<EventAssignment> & { event_id: string; user_id: string }) {
    return supabase.from('event_assignments').upsert(data, { onConflict: 'event_id,user_id' }).select().single();
  },

  deleteEventAssignment(id: string) {
    return supabase.from('event_assignments').delete().eq('id', id);
  },

  getEventMinutes(eventId: string) {
    return fetchTable<EventMinute>(supabase.from('event_minutes').select('*').eq('event_id', eventId).order('sort_order', { ascending: true }));
  },

  upsertEventMinute(data: Partial<EventMinute>) {
    if (data.id) return supabase.from('event_minutes').update(data).eq('id', data.id).select().single();
    return supabase.from('event_minutes').insert(data).select().single();
  },

  deleteEventMinute(id: string) {
    return supabase.from('event_minutes').delete().eq('id', id);
  },


  // ═══════════════════════════════════════════════
  // MODULE 2 — CRM Convertis (additional)
  // ═══════════════════════════════════════════════

  getConvertiById(id: string) {
    return supabase.from('convertis').select('*').eq('id', id).single();
  },

  deleteConverti(id: string) {
    return supabase.from('convertis').delete().eq('id', id);
  },

  getCellules() {
    return fetchTable<CelluleMaison>(supabase.from('cellules_maison').select('*').order('name'));
  },

  upsertCellule(data: Partial<CelluleMaison>) {
    if (data.id) return supabase.from('cellules_maison').update(data).eq('id', data.id).select().single();
    return supabase.from('cellules_maison').insert({ ...data, member_count: 0, created_at: new Date().toISOString() }).select().single();
  },

  getZonesEvangelisation() {
    return fetchTable<ZoneEvangelisation>(supabase.from('zones_evangelisation').select('*').order('name'));
  },

  // ═══════════════════════════════════════════════
  // MODULE 3 — Communication
  // ═══════════════════════════════════════════════

  async getPrayerRequests(status?: PrayerRequestStatus, visibility?: PrayerRequestVisibility) {
    const rows = await fetchTable<PrayerRequest>(
      supabase.from('prayer_requests').select('*').order('created_at', { ascending: false }),
    );
    /* Filtre de visibilité appliqué côté client : la colonne n'existe
       peut-être pas encore (migration 35 non exécutée). Les valeurs de statut
       diffèrent entre l'ancien type PrayerRequest et PrayerRequestStatus :
       comparaison en chaîne pour rester compatible avec les deux formats. */
    return rows.filter((r) => {
      if (status && (r.status as string) !== status) return false;
      if (visibility) {
        const vis = (r as unknown as Record<string, unknown>).visibility;
        if (vis !== undefined && vis !== visibility) return false;
      }
      return true;
    });
  },

  async upsertPrayerRequest(data: Partial<PrayerRequest>) {
    const row = { ...data } as Record<string, unknown>;
    if (row.id) {
      const { id, ...updates } = row;
      return lenientUpdate('prayer_requests', id as string, updates) as unknown as { data: PrayerRequest | null; error: { message: string } | null };
    }
    const { error, dropped } = await lenientInsert('prayer_requests', {
      ...row,
      status: 'nouveau',
      prayer_count: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    return { data: null, error: error ? { message: error } : null, dropped };
  },

  async updatePrayerRequestStatus(id: string, status: PrayerRequestStatus, response?: string, respondedBy?: string) {
    const update: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
    if (response) { update.response = response; update.responded_by = respondedBy; update.responded_at = new Date().toISOString(); }
    if (status === 'en_priere') {
      const { data } = await supabase.from('prayer_requests').select('prayer_count').eq('id', id).single();
      update.prayer_count = ((data as { prayer_count?: number } | null)?.prayer_count || 0) + 1;
    }
    return lenientUpdate('prayer_requests', id, update) as unknown as { data: PrayerRequest | null; error: { message: string } | null };
  },

  getCommunicationMessages(status?: string) {
    let q = supabase.from('communication_messages').select('*').order('created_at', { ascending: false });
    if (status) q = q.eq('status', status);
    return fetchTable<CommunicationMessage>(q);
  },

  upsertCommunicationMessage(data: Partial<CommunicationMessage>) {
    if (data.id) return supabase.from('communication_messages').update(data).eq('id', data.id).select().single();
    return supabase.from('communication_messages').insert({ ...data, status: 'draft', created_at: new Date().toISOString() }).select().single();
  },

  getMediaLibrary(category?: string, _accessRole?: string) {
    let q = supabase.from('media_library').select('*').order('created_at', { ascending: false });
    if (category) q = q.eq('category', category);
    return fetchTable<MediaLibraryItem>(q);
  },

  upsertMediaLibraryItem(data: Partial<MediaLibraryItem>) {
    if (data.id) return supabase.from('media_library').update(data).eq('id', data.id).select().single();
    return supabase.from('media_library').insert({ ...data, download_count: 0, created_at: new Date().toISOString() }).select().single();
  },

  deleteMediaLibraryItem(id: string) {
    return supabase.from('media_library').delete().eq('id', id);
  },

  incrementMediaDownload(id: string) {
    return supabase.from('media_library').select('download_count').eq('id', id).single().then(({ data }) =>
      supabase.from('media_library').update({ download_count: (data?.download_count || 0) + 1 }).eq('id', id)
    );
  },

  createPrayerRequest(data: Partial<PrayerRequest>) {
    return this.upsertPrayerRequest(data);
  },

  createCommunicationMessage(data: Partial<CommunicationMessage>) {
    return this.upsertCommunicationMessage(data);
  },

  createMediaLibraryItem(data: Partial<MediaLibraryItem>) {
    return this.upsertMediaLibraryItem(data);
  },

  getNewsletters() {
    return fetchTable<any>(supabase.from('newsletters').select('*').order('created_at', { ascending: false }).limit(50));
  },

  createNewsletter(data: Record<string, any>) {
    return supabase.from('newsletters').insert({ ...data, status: 'draft', created_at: new Date().toISOString() }).select().single();
  },

  getNewsletterSubscribers() {
    return fetchTable<NewsletterSubscriber>(
      supabase.from('newsletter_subscribers').select('*').order('created_at', { ascending: false }).limit(1000),
    );
  },

  // ═══════════════════════════════════════════════
  // MODULE 4 — Rapports & Statistiques
  // ═══════════════════════════════════════════════

  getMissionReports(status?: string) {
    let q = supabase.from('mission_reports').select('*').order('report_date', { ascending: false });
    if (status) q = q.eq('status', status);
    return fetchTable<MissionReport>(q);
  },

  upsertMissionReport(data: Partial<MissionReport>) {
    if (data.id) return supabase.from('mission_reports').update({ ...data, updated_at: new Date().toISOString() }).eq('id', data.id).select().single();
    return supabase.from('mission_reports').insert({ ...data, status: 'draft', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }).select().single();
  },

  getMissionFinances(reportId?: string) {
    let q = supabase.from('mission_finances').select('*').order('created_at', { ascending: false });
    if (reportId) q = q.eq('mission_report_id', reportId);
    return fetchTable<MissionFinance>(q);
  },

  upsertMissionFinance(data: Partial<MissionFinance>) {
    if (data.id) return supabase.from('mission_finances').update({ ...data, updated_at: new Date().toISOString() }).eq('id', data.id).select().single();
    return supabase.from('mission_finances').insert({ ...data, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }).select().single();
  },

  getImpactCounters(period?: string) {
    let q = supabase.from('impact_counters').select('*').order('period_value', { ascending: false }).limit(50);
    if (period) q = q.eq('period', period);
    return fetchTable<ImpactCounter>(q);
  },

  upsertImpactCounter(data: Partial<ImpactCounter>) {
    if (data.id) return supabase.from('impact_counters').update(data).eq('id', data.id).select().single();
    return supabase.from('impact_counters').insert({ ...data, created_at: new Date().toISOString() }).select().single();
  },

  getDashboardStats() {
    return supabase.rpc('get_dashboard_stats');
  },

  // ═══════════════════════════════════════════════
  // MODULE 5 — Espace Pastoral
  // ═══════════════════════════════════════════════

  getPastoralAlerts(status?: string, type?: string) {
    let q = supabase.from('pastoral_alerts').select('*').order('created_at', { ascending: false });
    if (status) q = q.eq('status', status);
    if (type) q = q.eq('type', type);
    return fetchTable<PastoralAlert>(q);
  },

  upsertPastoralAlert(data: Partial<PastoralAlert>) {
    if (data.id) return supabase.from('pastoral_alerts').update({ ...data, updated_at: new Date().toISOString() }).eq('id', data.id).select().single();
    return supabase.from('pastoral_alerts').insert({ ...data, status: 'ouverte', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }).select().single();
  },

  updatePastoralAlertStatus(id: string, status: string, resolvedBy?: string, resolutionNotes?: string) {
    const update: Record<string, any> = { status, updated_at: new Date().toISOString() };
    if (resolvedBy) { update.resolved_by = resolvedBy; update.resolved_at = new Date().toISOString(); }
    if (resolutionNotes) update.resolution_notes = resolutionNotes;
    return supabase.from('pastoral_alerts').update(update).eq('id', id).select().single();
  },

  getPastorSchedule(pastorId?: string, startDate?: string, endDate?: string) {
    let q = supabase.from('pastor_schedule').select('*').order('date', { ascending: true });
    if (pastorId) q = q.eq('pastor_id', pastorId);
    if (startDate) q = q.gte('date', startDate);
    if (endDate) q = q.lte('date', endDate);
    return fetchTable<PastorSchedule>(q);
  },

  upsertPastorSchedule(data: Partial<PastorSchedule>) {
    if (data.id) return supabase.from('pastor_schedule').update(data).eq('id', data.id).select().single();
    return supabase.from('pastor_schedule').insert({ ...data, created_at: new Date().toISOString() }).select().single();
  },

  deletePastorSchedule(id: string) {
    return supabase.from('pastor_schedule').delete().eq('id', id);
  },

  getVisitRequests(status?: string, assignedTo?: string) {
    let q = supabase.from('visit_requests').select('*').order('created_at', { ascending: false });
    if (status) q = q.eq('status', status);
    if (assignedTo) q = q.eq('assigned_to', assignedTo);
    return fetchTable<VisitRequest>(q);
  },

  upsertVisitRequest(data: Partial<VisitRequest>) {
    if (data.id) return supabase.from('visit_requests').update({ ...data, updated_at: new Date().toISOString() }).eq('id', data.id).select().single();
    return supabase.from('visit_requests').insert({ ...data, status: 'en_attente', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }).select().single();
  },

  getSpiritualAssessments(userId?: string) {
    let q = supabase.from('spiritual_assessments').select('*').order('created_at', { ascending: false });
    if (userId) q = q.eq('user_id', userId);
    return fetchTable<SpiritualAssessment>(q);
  },

  upsertSpiritualAssessment(data: Partial<SpiritualAssessment>) {
    if (data.id) return supabase.from('spiritual_assessments').update(data).eq('id', data.id).select().single();
    const { overall_score } = data;
    if (overall_score === undefined) {
      const scores = [data.prayer_life, data.bible_study, data.fellowship, data.evangelism, data.giving, data.service].filter((s): s is number => s !== undefined);
      data.overall_score = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
    }
    return supabase.from('spiritual_assessments').insert({ ...data, created_at: new Date().toISOString() }).select().single();
  },

  // ═══════════════════════════════════════════════
  // Notifications
  // ═══════════════════════════════════════════════

  getNotifications(userId: string) {
    return fetchTable<NotificationItem>(supabase.from('notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(50));
  },

  markNotificationRead(id: string) {
    return supabase.from('notifications').update({ is_read: true }).eq('id', id);
  },

  markAllNotificationsRead(userId: string) {
    return supabase.from('notifications').update({ is_read: true }).eq('user_id', userId);
  },

  createNotification(userId: string, title: string, body: string, type: string, link?: string, refTable?: string, refId?: string) {
    return supabase.from('notifications').insert({ user_id: userId, title, message: body, type, is_read: false, link: link ?? null, ref_table: refTable, ref_id: refId, created_at: new Date().toISOString() });
  },

  // ═══════════════════════════════════════════════
  // Profiles & Members
  // ═══════════════════════════════════════════════

  async getProfiles(roleLevel?: number, departmentId?: string) {
    let q = supabase.from('user_profiles').select('*').order('created_at', { ascending: false });
    if (roleLevel !== undefined) q = q.eq('role_level', roleLevel);
    if (departmentId) {
      const { data: deptMembers } = await supabase
        .from('department_members')
        .select('user_id')
        .eq('department_id', departmentId)
        .eq('is_active', true);
      if (deptMembers && deptMembers.length > 0) {
        const userIds = deptMembers.map(m => m.user_id);
        q = q.in('id', userIds);
      } else {
        return [];
      }
    }
    return fetchTable<UserProfile>(q);
  },

  updateUserRole(userId: string, roleLevel: number, _reason?: string) {
    return supabase.from('user_profiles').update({ role_level: roleLevel, updated_at: new Date().toISOString() }).eq('id', userId).select().single();
  },

  // ═══════════════════════════════════════════════
  // Creneaux (Serviteurs Schedule System)
  // ═══════════════════════════════════════════════

  getCreneaux(status?: string) {
    let q = supabase.from('creneaux').select('*').order('date', { ascending: false }).order('start_time');
    if (status) q = q.eq('status', status);
    return fetchTable<any>(q);
  },

  getCreneauResponses(creneauId?: string) {
    let q = supabase.from('creneau_responses').select('*').order('responded_at', { ascending: false });
    if (creneauId) q = q.eq('creneau_id', creneauId);
    return fetchTable<any>(q);
  },

  respondToCreneau(creneauId: string, responderId: string, responderName: string | null, status: string, notes?: string) {
    return supabase.from('creneau_responses').upsert({
      creneau_id: creneauId,
      responder_id: responderId,
      responder_name: responderName,
      status,
      notes: notes || '',
      responded_at: new Date().toISOString(),
      completed_at: status === 'termine' ? new Date().toISOString() : null,
    }, { onConflict: 'creneau_id,responder_id' }).select().single();
  },

  // ═══════════════════════════════════════════════
  // Event Comments
  // ═══════════════════════════════════════════════

  getEventComments(eventId: string) {
    return fetchTable<any>(supabase.from('event_comments').select('*').eq('event_id', eventId).order('created_at', { ascending: true }));
  },

  addEventComment(eventId: string, authorName: string, content: string, userId?: string) {
    return supabase.from('event_comments').insert({
      event_id: eventId,
      user_id: userId || null,
      author_name: authorName,
      content,
    }).select().single();
  },

  deleteEventComment(id: string) {
    return supabase.from('event_comments').delete().eq('id', id);
  },

  // ═══════════════════════════════════════════════
  // Inventory (matériel de l'église)
  // ═══════════════════════════════════════════════

  getInventoryItems(category?: InventoryItem['category']) {
    let query = supabase.from('inventory_items').select('*').order('name');
    if (category) query = query.eq('category', category);
    return fetchTable<InventoryItem>(query);
  },

  upsertInventoryItem(item: Partial<InventoryItem>) {
    const payload = { ...item, updated_at: new Date().toISOString() };
    // Without a primary key, `upsert` would target id = null and fail.
    const builder = item.id
      ? supabase.from('inventory_items').upsert(payload, { onConflict: 'id' })
      : supabase.from('inventory_items').insert(payload);
    return builder.select().single();
  },

  deleteInventoryItem(id: string) {
    return supabase.from('inventory_items').delete().eq('id', id);
  },

  getInventoryReservations(itemId: string) {
    return fetchTable<InventoryReservation>(
      supabase
        .from('inventory_reservations')
        .select('*')
        .eq('item_id', itemId)
        .order('reserved_date', { ascending: false }),
    );
  },

  upsertInventoryReservation(reservation: Partial<InventoryReservation>) {
    const builder = reservation.id
      ? supabase.from('inventory_reservations').upsert(reservation, { onConflict: 'id' })
      : supabase.from('inventory_reservations').insert(reservation);
    return builder.select().single();
  },
};

// ─── Content helper: build a map from page_contents rows ─────────
export function buildContentMap(contents: PageContent[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const c of contents) {
    map[`${c.section_key}.${c.field_key}`] = c.value;
  }
  return map;
}

// ─── Content helper: get a value with fallback ───────────────────
// Une valeur vide en base ne doit jamais effacer le texte par défaut du site.
export function getContent(map: Record<string, string>, section: string, field: string, fallback: string): string {
  const key = `${section}.${field}`;
  const value = key in map ? map[key] : '';
  return value && value.trim() ? value : fallback;
}

// ─── Settings helper: build a map from settings rows ─────────────
export function buildSettingsMap(settings: SiteSetting[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const s of settings) {
    map[s.key] = s.value;
  }
  return map;
}
