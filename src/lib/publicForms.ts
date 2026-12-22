/* ═══════════════════════════════════════════════════════════════════
   Accès publics sécurisés (RPC) avec repli transitoire.

   La migration 20261214000000 verrouille les écritures anon directes et
   expose des RPC validées côté serveur. Tant qu'elle n'est pas appliquée,
   les fonctions ci-dessous retombent sur les requêtes directes historiques
   (isMissingRpc) afin de ne jamais casser la production pendant la
   transition. Une fois la migration appliquée, seules les RPC répondent.
   ═══════════════════════════════════════════════════════════════════ */

import { supabase } from './supabase';
import { isMissingRpc } from './rpcErrors';
import type {
  WorshipFormLink,
  WorshipService,
  WorshipOratorForm,
  WorshipOratorPoint,
  WorshipOrderItem,
  WorshipOrderItemType,
  WorshipFormRecommendation,
  OratorBibleReference,
  OratorMessageLanguage,
  OratorMessageType,
} from '../types';

/** Conservé pour compatibilité : la détection vit dans rpcErrors.ts. */
export { isMissingRpc } from './rpcErrors';

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value) return null;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return asRecord(parsed);
    } catch {
      return null;
    }
  }
  if (Array.isArray(value)) return asRecord(value[0]);
  if (typeof value === 'object') return value as Record<string, unknown>;
  return null;
}

export type WorshipFormClosedReason = 'lien_expire' | 'date_limite';

export interface WorshipFormBundle {
  link: WorshipFormLink;
  service: WorshipService;
  existingForm: WorshipOratorForm | null;
  points: WorshipOratorPoint[];
  recommendations: WorshipFormRecommendation[];
  orderItems: WorshipOrderItem[];
  /** Formulaire clôturé (échéance passée) mais réponse déjà soumise : lecture seule. */
  closed: boolean;
  closedReason: WorshipFormClosedReason | null;
}

function normalizeBundle(raw: unknown, token: string): WorshipFormBundle | null {
  const value = asRecord(raw);
  const link = asRecord(value?.link);
  const service = asRecord(value?.service);
  if (!value || !link || !service) return null;

  const closedReasonRaw = typeof value.closed_reason === 'string' ? value.closed_reason : null;
  const closedReason: WorshipFormClosedReason | null =
    closedReasonRaw === 'lien_expire' || closedReasonRaw === 'date_limite' ? closedReasonRaw : null;

  return {
    link: {
      ...(link as unknown as WorshipFormLink),
      token,
      recipient_phone: null,
    },
    service: service as unknown as WorshipService,
    existingForm: (asRecord(value.existing_form) as unknown as WorshipOratorForm) ?? null,
    points: Array.isArray(value.points) ? (value.points as WorshipOratorPoint[]) : [],
    recommendations: Array.isArray(value.recommendations)
      ? (value.recommendations as WorshipFormRecommendation[])
      : [],
    orderItems: Array.isArray(value.order_items) ? (value.order_items as WorshipOrderItem[]) : [],
    closed: value.closed === true,
    closedReason,
  };
}

/* Mêmes contrôles que les RPC serveur, appliqués aussi au repli transitoire
   afin qu'un lien expiré ou une date limite dépassée ne puisse jamais être
   contourné côté client. */
function assertWorshipFormOpen(
  link: Pick<WorshipFormLink, 'expires_at'>,
  service: Pick<WorshipService, 'form_deadline_at'>,
): void {
  const now = Date.now();
  if (link.expires_at && new Date(link.expires_at).getTime() <= now) {
    throw new Error('Ce lien a expiré. Contactez le département média.');
  }
  if (service.form_deadline_at && new Date(service.form_deadline_at).getTime() <= now) {
    throw new Error(
      'La date limite pour soumettre ce formulaire est expirée. Contactez le département média.',
    );
  }
}

async function loadWorshipFormLegacy(token: string): Promise<WorshipFormBundle | null> {
  const { data: linkData, error } = await supabase
    .from('worship_form_links')
    .select('*')
    .eq('token', token)
    .maybeSingle();
  if (error || !linkData) return null;

  const link = linkData as WorshipFormLink;
  const { data: svcData } = await supabase
    .from('worship_services')
    .select('*')
    .eq('id', link.service_id)
    .maybeSingle();
  if (!svcData) return null;

  const service = svcData as WorshipService;
  assertWorshipFormOpen(link, service);

  const bundle: WorshipFormBundle = {
    link,
    service,
    existingForm: null,
    points: [],
    recommendations: [],
    orderItems: [],
    closed: false,
    closedReason: null,
  };

  if (link.link_type === 'orator') {
    const { data: formData } = await supabase
      .from('worship_orator_forms')
      .select('*')
      .eq('service_id', link.service_id)
      .maybeSingle();

    if (formData) {
      bundle.existingForm = formData as WorshipOratorForm;

      const { data: ptsData } = await supabase
        .from('worship_orator_points')
        .select('*')
        .eq('form_id', (formData as WorshipOratorForm).id)
        .order('position');
      bundle.points = (ptsData ?? []) as WorshipOratorPoint[];

      const { data: recoData } = await supabase
        .from('worship_form_recommendations')
        .select('*')
        .eq('form_id', (formData as WorshipOratorForm).id)
        .eq('target', 'orator')
        .order('created_at', { ascending: true });
      bundle.recommendations = (recoData ?? []) as WorshipFormRecommendation[];
    }
  } else {
    const { data: orderData } = await supabase
      .from('worship_order_items')
      .select('*')
      .eq('service_id', link.service_id)
      .order('position');
    bundle.orderItems = (orderData ?? []) as WorshipOrderItem[];
  }

  return bundle;
}

/** Charge le lien, le culte et le formulaire existant à partir du jeton. */
export async function loadWorshipForm(token: string): Promise<WorshipFormBundle | null> {
  if (!token) return null;

  const { data, error } = await supabase.rpc('get_worship_form', { p_token: token });

  if (!error) return data ? normalizeBundle(data, token) : null;
  if (!isMissingRpc(error)) throw new Error(error.message || 'Impossible de charger le formulaire.');
  return loadWorshipFormLegacy(token);
}

/* ── Soumission orateur ────────────────────────────────────────────── */

export interface OratorFormInput {
  oratorName: string;
  theme: string;
  subTheme?: string | null;
  bibleBook?: string | null;
  bibleChapter?: string | null;
  bibleVerses?: string | null;
  summary?: string | null;
  remarks?: string | null;
  points: Array<{ title: string; description?: string | null }>;
  /* Formulaire V2 */
  oratorPhone?: string | null;
  oratorEmail?: string | null;
  oratorTitle?: string | null;
  oratorChurch?: string | null;
  messageLanguage?: OratorMessageLanguage | null;
  messageType?: OratorMessageType | null;
  durationMinutes?: number | null;
  bibleReferences?: OratorBibleReference[];
}

export interface OratorFormResult {
  form: WorshipOratorForm;
  points: WorshipOratorPoint[];
}

async function submitOratorLegacy(token: string, input: OratorFormInput): Promise<OratorFormResult> {
  const { data: linkData, error: linkErr } = await supabase
    .from('worship_form_links')
    .select('*')
    .eq('token', token)
    .maybeSingle();
  if (linkErr || !linkData) throw new Error('Lien invalide ou introuvable.');
  const link = linkData as WorshipFormLink;

  const { data: svcData } = await supabase
    .from('worship_services')
    .select('id,form_deadline_at')
    .eq('id', link.service_id)
    .maybeSingle();
  if (!svcData) throw new Error('Service introuvable.');
  assertWorshipFormOpen(link, svcData as Pick<WorshipService, 'form_deadline_at'>);

  const { data: existing } = await supabase
    .from('worship_orator_forms')
    .select('id')
    .eq('service_id', link.service_id)
    .maybeSingle();

  const payload: Record<string, unknown> = {
    service_id: link.service_id,
    orator_name: input.oratorName,
    theme: input.theme,
    sub_theme: input.subTheme || null,
    bible_book: input.bibleBook || null,
    bible_chapter: input.bibleChapter || null,
    bible_verses: input.bibleVerses || null,
    summary: input.summary || null,
    remarks: input.remarks || null,
    orator_phone: input.oratorPhone || null,
    orator_email: input.oratorEmail || null,
    orator_title: input.oratorTitle || null,
    orator_church: input.oratorChurch || null,
    message_language: input.messageLanguage || null,
    message_type: input.messageType || null,
    duration_minutes: input.durationMinutes ?? null,
    bible_references: input.bibleReferences ?? [],
    status: 'submitted',
    submitted_at: new Date().toISOString(),
  };
  if ((existing as { id?: string } | null)?.id) payload.id = (existing as { id: string }).id;

  const { data: formData, error: formErr } = await supabase
    .from('worship_orator_forms')
    .upsert(payload, { onConflict: 'id' })
    .select()
    .single();
  if (formErr) throw new Error(formErr.message);

  const form = formData as WorshipOratorForm;
  await supabase.from('worship_orator_points').delete().eq('form_id', form.id);

  const pointsToInsert = input.points
    .filter((p) => p.title.trim())
    .map((p, i) => ({
      form_id: form.id,
      title: p.title.trim(),
      description: p.description?.trim() || null,
      position: i,
    }));

  if (pointsToInsert.length > 0) {
    await supabase.from('worship_orator_points').insert(pointsToInsert);
  }

  await supabase
    .from('worship_services')
    .update({ status: 'orator_submitted', orator_name: input.oratorName })
    .eq('id', link.service_id);

  await supabase.from('worship_form_links').update({ is_used: true }).eq('id', link.id);

  return {
    form: { ...form, status: 'submitted', submitted_at: new Date().toISOString() },
    points: pointsToInsert.map((p, i) => ({
      id: `local_${i}`,
      form_id: form.id,
      title: p.title,
      description: p.description,
      position: i,
      created_at: '',
    })) as WorshipOratorPoint[],
  };
}

function readOratorResult(data: unknown): OratorFormResult {
  const value = asRecord(data);
  const form = asRecord(value?.form);
  if (!form) throw new Error('Réponse du serveur invalide.');
  return {
    form: form as unknown as WorshipOratorForm,
    points: Array.isArray(value?.points) ? (value.points as WorshipOratorPoint[]) : [],
  };
}

export async function submitWorshipOratorForm(
  token: string,
  input: OratorFormInput,
): Promise<OratorFormResult> {
  const points = input.points.filter((p) => p.title.trim());

  const v2 = await supabase.rpc('submit_worship_orator_form', {
    p_token: token,
    p_orator_name: input.oratorName,
    p_theme: input.theme,
    p_sub_theme: input.subTheme || null,
    p_bible_book: input.bibleBook || null,
    p_bible_chapter: input.bibleChapter || null,
    p_bible_verses: input.bibleVerses || null,
    p_summary: input.summary || null,
    p_remarks: input.remarks || null,
    p_points: points,
    p_orator_phone: input.oratorPhone || null,
    p_orator_email: input.oratorEmail || null,
    p_orator_title: input.oratorTitle || null,
    p_orator_church: input.oratorChurch || null,
    p_message_language: input.messageLanguage || null,
    p_message_type: input.messageType || null,
    p_duration_minutes: input.durationMinutes ?? null,
    p_bible_references: input.bibleReferences ?? [],
  });

  if (!v2.error) return readOratorResult(v2.data);
  if (!isMissingRpc(v2.error)) throw new Error(v2.error.message || 'Erreur lors de la soumission');

  /* Migration V2 pas encore appliquée : on tente l'ancienne signature pour
     ne jamais bloquer l'orateur (les champs V2 seront enregistrés dès que la
     migration est en place). */
  const legacyRpc = await supabase.rpc('submit_worship_orator_form', {
    p_token: token,
    p_orator_name: input.oratorName,
    p_theme: input.theme,
    p_sub_theme: input.subTheme || null,
    p_bible_book: input.bibleBook || null,
    p_bible_chapter: input.bibleChapter || null,
    p_bible_verses: input.bibleVerses || null,
    p_summary: input.summary || null,
    p_remarks: input.remarks || null,
    p_points: points,
  });

  if (!legacyRpc.error) return readOratorResult(legacyRpc.data);
  if (!isMissingRpc(legacyRpc.error)) throw new Error(legacyRpc.error.message || 'Erreur lors de la soumission');
  return submitOratorLegacy(token, input);
}

/** Accusé de réception d'une recommandation du département média (jeton public). */
export async function acknowledgeOratorRecommendation(
  token: string,
  recommendationId: string,
): Promise<string | null> {
  const { data, error } = await supabase.rpc('ack_worship_recommendation', {
    p_token: token,
    p_recommendation_id: recommendationId,
  });
  if (error) {
    if (isMissingRpc(error)) return null;
    throw new Error(error.message || 'Impossible d’enregistrer la prise de connaissance.');
  }
  const value = asRecord(data);
  return typeof value?.acknowledged_at === 'string' ? value.acknowledged_at : new Date().toISOString();
}

/* ── Soumission président de culte ─────────────────────────────────── */

export interface PresidentOrderInput {
  presidentName: string;
  items: Array<{
    item_type: WorshipOrderItemType;
    custom_label?: string | null;
    notes?: string | null;
    duration_minutes: number;
  }>;
}

export interface PresidentOrderResult {
  items: WorshipOrderItem[];
}

async function submitPresidentLegacy(
  token: string,
  input: PresidentOrderInput,
): Promise<PresidentOrderResult> {
  const { data: linkData, error: linkErr } = await supabase
    .from('worship_form_links')
    .select('*')
    .eq('token', token)
    .maybeSingle();
  if (linkErr || !linkData) throw new Error('Lien invalide ou introuvable.');
  const link = linkData as WorshipFormLink;

  const { data: svc } = await supabase
    .from('worship_services')
    .select('president_name,form_deadline_at')
    .eq('id', link.service_id)
    .maybeSingle();
  if (!svc) throw new Error('Service introuvable.');
  assertWorshipFormOpen(link, svc as Pick<WorshipService, 'form_deadline_at'>);

  await supabase.from('worship_order_items').delete().eq('service_id', link.service_id);

  const itemsToInsert = input.items.map((item, i) => ({
    service_id: link.service_id,
    item_type: item.item_type,
    custom_label: item.custom_label?.trim() || null,
    notes: item.notes?.trim() || null,
    duration_minutes: item.duration_minutes || 10,
    position: i,
  }));

  if (itemsToInsert.length > 0) {
    const { error } = await supabase.from('worship_order_items').insert(itemsToInsert);
    if (error) throw new Error(error.message);
  }

  await supabase
    .from('worship_services')
    .update({
      status: 'president_submitted',
      president_name: input.presidentName.trim() || (svc as { president_name?: string } | null)?.president_name || null,
    })
    .eq('id', link.service_id);

  await supabase.from('worship_form_links').update({ is_used: true }).eq('id', link.id);

  return {
    items: itemsToInsert.map((item, i) => ({
      id: `local_${i}`,
      ...item,
      created_at: '',
    })) as unknown as WorshipOrderItem[],
  };
}

export async function submitWorshipPresidentForm(
  token: string,
  input: PresidentOrderInput,
): Promise<PresidentOrderResult> {
  const { data, error } = await supabase.rpc('submit_worship_president_form', {
    p_token: token,
    p_president_name: input.presidentName || null,
    p_items: input.items,
  });

  if (!error) {
    const value = asRecord(data);
    return {
      items: Array.isArray(value?.items) ? (value.items as WorshipOrderItem[]) : [],
    };
  }

  if (!isMissingRpc(error)) throw new Error(error.message || 'Erreur lors de la soumission');
  return submitPresidentLegacy(token, input);
}

/* ── Cultes spéciaux publics (accueil) ─────────────────────────────── */

export interface PublicWorshipService {
  date: string;
  time: string | null;
  type: string;
}

export async function loadPublicWorshipServices(): Promise<PublicWorshipService[]> {
  const { data, error } = await supabase.rpc('get_public_worship_services');
  if (!error) {
    return Array.isArray(data) ? (data as PublicWorshipService[]) : [];
  }
  if (!isMissingRpc(error)) throw new Error(error.message);

  const today = new Date().toISOString().slice(0, 10);
  const { data: rows } = await supabase
    .from('worship_services')
    .select('date,time,type')
    .neq('status', 'cancelled')
    .gte('date', today)
    .order('date', { ascending: true })
    .order('time', { ascending: true })
    .limit(6);
  return (rows ?? []) as PublicWorshipService[];
}

/* ── Communiqué par lien à jeton ───────────────────────────────────── */

export interface PublicCommunication {
  id: string;
  title: string;
  excerpt: string | null;
  content: string;
  category: string | null;
  published_at: string | null;
}

export async function loadCommunicationByToken(token: string): Promise<PublicCommunication | null> {
  if (!token) return null;

  const { data, error } = await supabase.rpc('get_communication_by_token', { p_token: token });
  if (!error) return (asRecord(data) as unknown as PublicCommunication) ?? null;
  if (!isMissingRpc(error)) return null;

  const { data: row } = await supabase
    .from('communications')
    .select('id,title,excerpt,content,category,published_at')
    .eq('link_token', token)
    .eq('is_active', true)
    .maybeSingle();
  return (row as PublicCommunication) ?? null;
}
