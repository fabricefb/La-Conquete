import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  Calendar, Users, Mic, MonitorPlay, Clock, AlertTriangle, Loader2,
  Info, Timer, ChevronDown, ChevronUp, BookOpen, Eye, Send, Copy,
  RefreshCw, MessageSquare, CheckCircle, Plus, Trash2, Edit3, X, Save, Printer,
} from '../../lib/icons';
import {
  WORSHIP_TYPE_CONFIGS, SERVICE_TYPE_LABELS, STATUS_CONFIG, CULTE_TYPE_GROUPS,
  isTableNotFoundError, formatDate, formatTime, getDeadlineInfo, ORDER_ITEM_TYPES,
  enrichServicesWithDeadlines, BIBLE_BOOKS,
} from '../admin/tabs/PlanificationTab';
import type { WorshipService, WorshipOratorForm, WorshipOratorPoint, WorshipOrderItem, WorshipFormLink, WorshipOrderItemType, WorshipServiceType, WorshipFormRecommendation, RecommendationTarget, OratorMessageLanguage, OratorMessageType } from '../../types';
import { ORATOR_LANGUAGE_LABELS, ORATOR_MESSAGE_TYPE_LABELS } from '../../types';
import { openWhatsApp } from '../../lib/whatsapp';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const BASE_URL = typeof window !== 'undefined' ? window.location.origin : '';

const WEEKLY_TYPES = [
  'enseignement_priere', 'jeune_priere', 'jeune_gen_espoir', 'adoration_louange',
] as const;

function generateToken(): string {
  const arr = new Uint8Array(24);
  crypto.getRandomValues(arr);
  return Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
}

/** Numéro congolais saisi en local (09…) → format international 243… */
function normalizeCongolesePhone(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('0')) return `243${digits.slice(1)}`;
  return digits;
}

function buildOratorMessage(service: Pick<WorshipService, 'date' | 'time' | 'type'>, url: string, name: string): string {
  const typeLabel = SERVICE_TYPE_LABELS[service.type] ?? service.type;
  return (
    `Bonjour${name ? ` ${name}` : ''},\n\n` +
    `Voici le lien pour remplir le formulaire de l'orateur du culte du ${formatDate(service.date)} (${formatTime(service.time)}) — ${typeLabel} :\n\n` +
    `${url}\n\n` +
    `Merci de le remplir au moins une heure avant le culte.\n` +
    `Ce lien expire dans 7 jours.\n\n` +
    `— Département Média & Communication`
  );
}

/** Colonnes V2 (migration 20261222) pas encore appliquées en base. */
function isMissingColumnError(err: unknown): boolean {
  const msg = String((err as { message?: string } | null)?.message || '').toLowerCase();
  return msg.includes('column') && (msg.includes('does not exist') || msg.includes('schema cache') || msg.includes('could not find'));
}

function escapeHtml(value: unknown): string {
  const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, (c) => map[c] || c);
}

/** Fiche orateur imprimable (papier sobre, encre noire) — « Imprimer / PDF ». */
function printOratorSheet(service: WorshipService, form: WorshipOratorForm, points: WorshipOratorPoint[]) {
  const typeLabel = SERVICE_TYPE_LABELS[service.type] ?? service.type;
  const refs: Array<{ book: string; chapter: string; verses: string; text: string }> =
    Array.isArray(form.bible_references) && form.bible_references.length > 0
      ? form.bible_references.map((r) => ({ book: r.book, chapter: String(r.chapter ?? ''), verses: String(r.verses ?? ''), text: r.text || '' }))
      : (form.bible_book ? [{ book: form.bible_book, chapter: form.bible_chapter || '', verses: form.bible_verses || '', text: '' }] : []);
  const meta: string[] = [];
  if (form.message_type) meta.push(ORATOR_MESSAGE_TYPE_LABELS[form.message_type] ?? form.message_type);
  if (form.message_language) meta.push(ORATOR_LANGUAGE_LABELS[form.message_language] ?? form.message_language);
  if (form.duration_minutes) meta.push(`${form.duration_minutes} min`);

  const block = (label: string, value: string) => value
    ? `<div class="row"><span class="label">${escapeHtml(label)}</span><span class="value">${escapeHtml(value)}</span></div>`
    : '';
  const para = (label: string, value?: string | null) => value
    ? `<h2>${escapeHtml(label)}</h2><p class="pre">${escapeHtml(value)}</p>`
    : '';

  const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>Fiche orateur — ${escapeHtml(formatDate(service.date))}</title>
<style>
  @page { margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #111; margin: 0; font-size: 12.5pt; line-height: 1.5; }
  header { border-bottom: 2px solid #111; padding-bottom: 10px; margin-bottom: 6px; }
  .kicker { font-family: Arial, Helvetica, sans-serif; font-size: 8.5pt; letter-spacing: .18em; text-transform: uppercase; margin: 0 0 4px; }
  h1 { font-size: 20pt; margin: 0; line-height: 1.15; }
  .sub { font-family: Arial, Helvetica, sans-serif; font-size: 10pt; color: #333; margin-top: 4px; }
  h2 { font-family: Arial, Helvetica, sans-serif; font-size: 8.5pt; letter-spacing: .16em; text-transform: uppercase; margin: 18px 0 4px; border-bottom: 1px solid #999; padding-bottom: 3px; }
  .row { display: flex; gap: 12px; padding: 3px 0; border-bottom: 1px solid #e2e2e2; }
  .label { font-family: Arial, Helvetica, sans-serif; font-size: 8.5pt; text-transform: uppercase; letter-spacing: .08em; color: #444; width: 110px; flex: none; padding-top: 2px; }
  .value { flex: 1; }
  p { margin: 4px 0; }
  .pre { white-space: pre-wrap; }
  ol { margin: 4px 0; padding-left: 20px; }
  ol li { margin-bottom: 4px; }
  .verse-text { font-style: italic; color: #222; }
  footer { margin-top: 28px; padding-top: 8px; border-top: 1px solid #111; font-family: Arial, Helvetica, sans-serif; font-size: 8pt; color: #444; display: flex; justify-content: space-between; }
</style></head>
<body>
  <header>
    <p class="kicker">Église Évangélique La Conquête · Département Média &amp; Communication</p>
    <h1>Fiche orateur — ${escapeHtml(typeLabel)}</h1>
    <div class="sub">${escapeHtml(formatDate(service.date))} · ${escapeHtml(formatTime(service.time))}${meta.length ? ' · ' + escapeHtml(meta.join(' · ')) : ''}</div>
  </header>
  <h2>Orateur</h2>
  ${block('Nom', form.orator_name || service.orator_name || '—')}
  ${block('Fonction', form.orator_title || '')}
  ${block('Assemblée', form.orator_church || '')}
  ${block('Téléphone', form.orator_phone || '')}
  ${block('E-mail', form.orator_email || '')}
  <h2>Thème du message</h2>
  ${block('Thème', form.theme || '—')}
  ${block('Sous-thème', form.sub_theme || '')}
  ${refs.length > 0 ? `<h2>Versets bibliques</h2>${refs.map((r) => `<p><strong>${escapeHtml(r.book)} ${escapeHtml(r.chapter)}:${escapeHtml(r.verses)}</strong>${r.text ? ` <span class="verse-text">— ${escapeHtml(r.text)}</span>` : ''}</p>`).join('')}` : ''}
  ${points.length > 0 ? `<h2>Grands points du message</h2><ol>${points.map((p) => `<li><strong>${escapeHtml(p.title)}</strong>${p.description ? ` — ${escapeHtml(p.description)}` : ''}</li>`).join('')}</ol>` : ''}
  ${para('Résumé', form.summary)}
  ${para('Remarques', form.remarks)}
  <footer>
    <span>Réf. ${escapeHtml(String(form.id || '').slice(0, 8).toUpperCase())}${(form.edit_count ?? 0) > 0 ? ` · modifié ${form.edit_count} fois` : ''}</span>
    <span>Édité le ${escapeHtml(new Date().toLocaleDateString('fr-FR'))}</span>
  </footer>
</body></html>`;

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
  document.body.appendChild(iframe);
  const win = iframe.contentWindow;
  if (!win) { iframe.remove(); return; }
  win.document.open();
  win.document.write(html);
  win.document.close();
  const cleanup = () => { if (iframe.parentNode) iframe.parentNode.removeChild(iframe); };
  win.addEventListener('afterprint', () => setTimeout(cleanup, 500));
  setTimeout(() => {
    try { win.focus(); win.print(); } catch { /* impression indisponible */ }
    setTimeout(cleanup, 60000);
  }, 300);
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_CONFIG[status as keyof typeof STATUS_CONFIG];
  if (!cfg) return null;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${cfg.color}`}>
      {cfg.label}
    </span>
  );
}

function DeadlineChip({ deadlineAt }: { deadlineAt: string | null }) {
  if (!deadlineAt) return null;
  const info = getDeadlineInfo(deadlineAt);
  if (!info) return null;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${info.cls}`}>
      <Timer className="h-2.5 w-2.5" />
      {info.label}
    </span>
  );
}

/** Inline orator form for admin direct submission */
function AdminOratorForm({
  service, existingForm, onSubmit, onCancel,
}: {
  service: WorshipService;
  existingForm: WorshipOratorForm | null;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const { addToast } = useToast();
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState(existingForm?.orator_name || service.orator_name || '');
  const [theme, setTheme] = useState(existingForm?.theme || '');
  const [subTheme, setSubTheme] = useState(existingForm?.sub_theme || '');
  const [bibleBook, setBibleBook] = useState(existingForm?.bible_book || '');
  const [bibleChapter, setBibleChapter] = useState(existingForm?.bible_chapter || '');
  const [bibleVerses, setBibleVerses] = useState(existingForm?.bible_verses || '');
  const [summary, setSummary] = useState(existingForm?.summary || '');
  const [remarks, setRemarks] = useState(existingForm?.remarks || '');
  const [phone, setPhone] = useState(existingForm?.orator_phone || '');
  const [email, setEmail] = useState(existingForm?.orator_email || '');
  const [title, setTitle] = useState(existingForm?.orator_title || '');
  const [church, setChurch] = useState(existingForm?.orator_church || '');
  const [messageLanguage, setMessageLanguage] = useState<OratorMessageLanguage>((existingForm?.message_language as OratorMessageLanguage) || 'francais');
  const [messageType, setMessageType] = useState<OratorMessageType>((existingForm?.message_type as OratorMessageType) || 'predication');
  const [duration, setDuration] = useState(existingForm?.duration_minutes != null ? String(existingForm.duration_minutes) : '');
  const [points, setPoints] = useState(
    existingForm ? [] : [{ title: '', description: '' }]
  );

  const handleSave = async () => {
    if (!name.trim() || !theme.trim()) {
      addToast({ type: 'error', message: 'Nom de l\'orateur et thème sont requis.' });
      return;
    }
    if (duration.trim() !== '') {
      const d = Number(duration);
      if (!Number.isInteger(d) || d < 5 || d > 240) {
        addToast({ type: 'error', message: 'La durée doit être un nombre de minutes entre 5 et 240.' });
        return;
      }
    }
    setSaving(true);
    try {
      const now = new Date().toISOString();
      // Champs historiques + champs V2 (migration 20261222)
      const baseData = {
        service_id: service.id,
        orator_name: name.trim(),
        theme: theme.trim(),
        sub_theme: subTheme.trim() || null,
        bible_book: bibleBook || null,
        bible_chapter: bibleChapter || null,
        bible_verses: bibleVerses || null,
        summary: summary.trim() || null,
        remarks: remarks.trim() || null,
        status: 'submitted',
      };
      const v2Data = {
        orator_phone: normalizeCongolesePhone(phone) || null,
        orator_email: email.trim().toLowerCase() || null,
        orator_title: title.trim() || null,
        orator_church: church.trim() || null,
        message_language: messageLanguage,
        message_type: messageType,
        duration_minutes: duration.trim() !== '' ? Number(duration) : null,
      };

      let formId = existingForm?.id;
      if (existingForm) {
        const res = await supabase.from('worship_orator_forms').update({ ...baseData, ...v2Data, updated_at: now }).eq('id', existingForm.id);
        if (res.error && isMissingColumnError(res.error)) {
          // Migration V2 pas encore appliquée : on enregistre les champs historiques.
          const retry = await supabase.from('worship_orator_forms').update(baseData).eq('id', existingForm.id);
          if (retry.error) throw retry.error;
        } else if (res.error) {
          throw res.error;
        }
      } else {
        const res = await supabase.from('worship_orator_forms').insert({ ...baseData, ...v2Data, submitted_at: now, first_submitted_at: now }).select().single();
        if (res.error && isMissingColumnError(res.error)) {
          const retry = await supabase.from('worship_orator_forms').insert({ ...baseData, submitted_at: now }).select().single();
          if (retry.error) throw retry.error;
          formId = retry.data?.id;
        } else if (res.error) {
          throw res.error;
        } else {
          formId = res.data?.id;
        }
      }

      // Save points (only for new submissions, existing points were loaded from DB)
      if (formId && points.length > 0) {
        const validPoints = points.filter(p => p.title.trim());
        if (validPoints.length > 0) {
          await supabase.from('worship_orator_points').delete().eq('form_id', formId);
          const { error: ptErr } = await supabase.from('worship_orator_points').insert(
            validPoints.map((p, i) => ({ form_id: formId, title: p.title.trim(), description: p.description.trim() || null, position: i }))
          );
          if (ptErr) console.error('Points error:', ptErr);
        }
      }

      // Update service status
      await supabase.from('worship_services').update({ status: 'orator_submitted', orator_name: name.trim() }).eq('id', service.id);

      addToast({ type: 'success', message: 'Formulaire orateur enregistré avec succès !' });
      onSubmit();
    } catch (err: any) {
      addToast({ type: 'error', message: err.message || 'Erreur lors de l\'enregistrement' });
    } finally {
      setSaving(false);
    }
  };

  const addPoint = () => setPoints([...points, { title: '', description: '' }]);
  const removePoint = (i: number) => setPoints(points.filter((_, idx) => idx !== i));
  const updatePoint = (i: number, field: 'title' | 'description', value: string) => {
    const updated = [...points];
    updated[i][field] = value;
    setPoints(updated);
  };

  const inputCls = 'w-full rounded-lg bg-white/5 border border-white/10 px-3 py-2 text-sm text-cream placeholder-muted/50 focus:outline-none focus:border-accent-400/40 focus:ring-1 focus:ring-accent-400/20 transition-colors';
  const labelCls = 'block text-[11px] font-medium text-muted mb-1';

  return (
    <div className="bg-amber-500/5 rounded-lg p-3.5 border border-amber-500/15 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-[11px] text-amber-400 font-semibold uppercase tracking-wider">Remplir le formulaire orateur</p>
        <button onClick={onCancel} className="text-muted hover:text-cream transition-colors"><X className="h-4 w-4" /></button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div><label className={labelCls}>Nom de l'orateur *</label><input className={inputCls} value={name} onChange={e => setName(e.target.value)} placeholder="Nom de l'orateur" /></div>
        <div><label className={labelCls}>Thème *</label><input className={inputCls} value={theme} onChange={e => setTheme(e.target.value)} placeholder="Thème du message" /></div>
        <div><label className={labelCls}>Sous-thème</label><input className={inputCls} value={subTheme} onChange={e => setSubTheme(e.target.value)} placeholder="Sous-thème (optionnel)" /></div>
        <div className="flex gap-2">
          <div className="flex-1"><label className={labelCls}>Livre biblique</label><select className={inputCls} value={bibleBook} onChange={e => setBibleBook(e.target.value)}>
            <option value="">-- Livre --</option>
            {BIBLE_BOOKS.map(b => <option key={b} value={b}>{b}</option>)}
          </select></div>
          <div className="w-20"><label className={labelCls}>Chap.</label><input className={inputCls} value={bibleChapter} onChange={e => setBibleChapter(e.target.value)} placeholder="10" /></div>
          <div className="w-20"><label className={labelCls}>Verset</label><input className={inputCls} value={bibleVerses} onChange={e => setBibleVerses(e.target.value)} placeholder="1-5" /></div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div><label className={labelCls}>Téléphone / WhatsApp</label><input className={inputCls} value={phone} onChange={e => setPhone(e.target.value)} placeholder="0812 345 678" inputMode="tel" /></div>
        <div><label className={labelCls}>Fonction / titre</label><input className={inputCls} value={title} onChange={e => setTitle(e.target.value)} placeholder="Pasteur, Évangéliste, Ancien…" /></div>
        <div><label className={labelCls}>Assemblée d'origine</label><input className={inputCls} value={church} onChange={e => setChurch(e.target.value)} placeholder="Église locale" /></div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div><label className={labelCls}>E-mail</label><input className={inputCls} type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="nom@exemple.com" /></div>
        <div><label className={labelCls}>Type de message</label><select className={inputCls} value={messageType} onChange={e => setMessageType(e.target.value as OratorMessageType)}>
          {(Object.keys(ORATOR_MESSAGE_TYPE_LABELS) as OratorMessageType[]).map(k => <option key={k} value={k} className="bg-[#161616]">{ORATOR_MESSAGE_TYPE_LABELS[k]}</option>)}
        </select></div>
        <div><label className={labelCls}>Langue</label><select className={inputCls} value={messageLanguage} onChange={e => setMessageLanguage(e.target.value as OratorMessageLanguage)}>
          {(Object.keys(ORATOR_LANGUAGE_LABELS) as OratorMessageLanguage[]).map(k => <option key={k} value={k} className="bg-[#161616]">{ORATOR_LANGUAGE_LABELS[k]}</option>)}
        </select></div>
        <div><label className={labelCls}>Durée (min)</label><input className={inputCls} type="number" min={5} max={240} step={5} value={duration} onChange={e => setDuration(e.target.value)} placeholder="35" /></div>
      </div>

      {/* Points du message */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className={labelCls}>Points du message</label>
          <button onClick={addPoint} type="button" className="inline-flex items-center gap-1 text-[10px] text-amber-400 hover:text-amber-300 transition-colors"><Plus className="h-3 w-3" /> Ajouter</button>
        </div>
        <div className="space-y-2">
          {points.map((pt, i) => (
            <div key={i} className="flex gap-2 items-start">
              <span className="text-[10px] text-muted mt-2.5 w-4 shrink-0">{i + 1}.</span>
              <input className={`${inputCls} flex-1`} value={pt.title} onChange={e => updatePoint(i, 'title', e.target.value)} placeholder="Titre du point" />
              <input className={`${inputCls} flex-1`} value={pt.description} onChange={e => updatePoint(i, 'description', e.target.value)} placeholder="Description" />
              <button onClick={() => removePoint(i)} type="button" className="text-red-400/60 hover:text-red-400 mt-2.5"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          ))}
        </div>
      </div>

      <div><label className={labelCls}>Résumé</label><textarea className={`${inputCls} min-h-[60px] resize-y`} value={summary} onChange={e => setSummary(e.target.value)} placeholder="Résumé du message..." /></div>
      <div><label className={labelCls}>Remarques</label><textarea className={`${inputCls} min-h-[40px] resize-y`} value={remarks} onChange={e => setRemarks(e.target.value)} placeholder="Remarques pour le département média..." /></div>

      <button onClick={handleSave} disabled={saving || !name.trim() || !theme.trim()} className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-sm font-medium transition-colors disabled:opacity-40 border border-amber-500/20">
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        {existingForm ? 'Mettre à jour le formulaire' : 'Enregistrer le formulaire orateur'}
      </button>
    </div>
  );
}

/** Envoi du formulaire au prédicateur — nom, WhatsApp, lien et expiration. */
function SendOratorPanel({
  service, link, onDone, onCancel,
}: {
  service: WorshipService;
  link: WorshipFormLink | undefined;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { addToast } = useToast();
  const [name, setName] = useState(link?.recipient_name || service.orator_name || '');
  const [phone, setPhone] = useState(link?.recipient_phone || '');
  const [saving, setSaving] = useState<'whatsapp' | 'copy' | null>(null);
  const [token] = useState(() => link?.token || generateToken());

  const url = `${BASE_URL}/#/form-orateur/${token}`;
  const typeLabel = SERVICE_TYPE_LABELS[service.type] ?? service.type;
  const greeting = name.trim() || service.orator_name || '';
  const message = buildOratorMessage(service, url, greeting);

  const normalizePhone = normalizeCongolesePhone;

  const expiryFor = (): string => {
    const sevenDays = Date.now() + 7 * 24 * 60 * 60 * 1000;
    const deadline = service.form_deadline_at ? new Date(service.form_deadline_at).getTime() : 0;
    return new Date(Math.max(sevenDays, deadline)).toISOString();
  };

  const persist = async (markSent: boolean): Promise<string> => {
    const cleanPhone = normalizePhone(phone);
    const payload = {
      recipient_name: name.trim() || null,
      recipient_phone: cleanPhone || null,
      expires_at: expiryFor(),
      ...(markSent ? { sent_at: new Date().toISOString() } : {}),
    };

    if (link) {
      const { error } = await supabase.from('worship_form_links').update(payload).eq('id', link.id);
      if (error) throw error;
    } else {
      await supabase.from('worship_form_links').delete().eq('service_id', service.id).eq('link_type', 'orator');
      const { error } = await supabase.from('worship_form_links').insert({
        service_id: service.id,
        link_type: 'orator',
        token,
        is_used: false,
        ...payload,
      });
      if (error) throw error;
    }
    return cleanPhone;
  };

  const handleWhatsApp = async () => {
    if (!name.trim()) {
      addToast({ type: 'error', message: 'Indiquez le nom du prédicateur.' });
      return;
    }
    setSaving('whatsapp');
    try {
      const cleanPhone = await persist(true);
      openWhatsApp(cleanPhone || null, message);
      addToast({ type: 'success', message: 'WhatsApp ouvert sur le message du prédicateur' });
      onDone();
    } catch (err: any) {
      addToast({ type: 'error', message: err.message || "Impossible de préparer l'envoi" });
    } finally {
      setSaving(null);
    }
  };

  const handleCopy = async () => {
    if (!name.trim()) {
      addToast({ type: 'error', message: 'Indiquez le nom du prédicateur.' });
      return;
    }
    setSaving('copy');
    try {
      await persist(false);
      await navigator.clipboard.writeText(url);
      addToast({ type: 'success', message: 'Lien copié' });
      onDone();
    } catch (err: any) {
      addToast({ type: 'error', message: err.message || 'Impossible de copier le lien' });
    } finally {
      setSaving(null);
    }
  };

  const inputCls = 'w-full rounded-md bg-white/5 border border-white/10 px-2.5 py-1.5 text-[12.5px] text-cream placeholder-muted/50 focus:outline-none focus:border-accent-400/40 transition-colors';

  return (
    <div className="border-t border-accent-400/15 bg-accent-400/[0.02] px-3.5 sm:px-4 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-accent-400">Envoyer au prédicateur</p>
          <p className="truncate text-[11px] text-muted">
            {formatDate(service.date)} · {formatTime(service.time)} · {typeLabel}
          </p>
        </div>
        <button onClick={onCancel} className="shrink-0 text-muted hover:text-cream transition-colors" aria-label="Fermer">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-2 flex flex-col gap-1.5 sm:flex-row sm:items-center">
        <input className={`${inputCls} sm:flex-1`} value={name} onChange={e => setName(e.target.value)} placeholder="Nom du prédicateur *" aria-label="Nom du prédicateur" />
        <input className={`${inputCls} sm:w-40`} value={phone} onChange={e => setPhone(e.target.value)} placeholder="WhatsApp (09…)" inputMode="tel" aria-label="WhatsApp" />
        <div className="flex gap-1.5">
          <button
            onClick={handleWhatsApp}
            disabled={saving !== null}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-green-500/25 bg-green-500/10 px-2.5 py-1.5 text-[12px] font-medium text-green-300 transition-colors hover:bg-green-500/20 disabled:opacity-50 sm:flex-none"
          >
            {saving === 'whatsapp' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
            WhatsApp
          </button>
          <button
            onClick={handleCopy}
            disabled={saving !== null}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-[12px] font-medium text-muted transition-colors hover:bg-white/10 hover:text-cream disabled:opacity-50 sm:flex-none"
            title="Copier le lien du formulaire"
          >
            {saving === 'copy' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Copy className="h-3 w-3" />}
            Lien
          </button>
        </div>
      </div>

      <details className="mt-1.5 group">
        <summary className="cursor-pointer list-none text-[10px] uppercase tracking-[0.12em] text-muted/60 transition-colors hover:text-muted">
          Aperçu du message
        </summary>
        <pre className="mt-1.5 whitespace-pre-wrap break-words rounded-md border border-line/20 bg-white/[0.02] p-2.5 font-sans text-[11px] leading-relaxed text-cream/70">{message}</pre>
      </details>
    </div>
  );
}

/** Programmation d'un culte + envoi immédiat du formulaire à l'orateur */
function ScheduleServicePanel({
  onCreated, onCancel,
}: {
  onCreated: () => void;
  onCancel: () => void;
}) {
  const { user } = useAuth();
  const { addToast } = useToast();
  const [type, setType] = useState<WorshipServiceType>('adoration_louange');
  const [date, setDate] = useState('');
  const [time, setTime] = useState(WORSHIP_TYPE_CONFIGS.adoration_louange.defaultTime);
  const [oratorName, setOratorName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState<'send' | 'save' | null>(null);

  const today = new Date().toISOString().slice(0, 10);

  const handleTypeChange = (value: WorshipServiceType) => {
    setType(value);
    setTime(WORSHIP_TYPE_CONFIGS[value].defaultTime);
  };

  const create = async (send: boolean) => {
    if (!date) {
      addToast({ type: 'error', message: 'Choisissez la date du culte.' });
      return;
    }
    if (send && !oratorName.trim()) {
      addToast({ type: 'error', message: "Indiquez le nom de l'orateur." });
      return;
    }

    setSaving(send ? 'send' : 'save');
    try {
      const { data, error } = await supabase
        .from('worship_services')
        .insert({
          date,
          time,
          type,
          orator_name: oratorName.trim() || null,
          status: 'planned',
          created_by: user?.id ?? null,
        })
        .select()
        .single();
      if (error) throw error;

      const service = data as WorshipService;

      if (send) {
        const token = generateToken();
        const cleanPhone = normalizeCongolesePhone(phone);
        const culteAt = new Date(`${date}T${time}`).getTime() - 12 * 60 * 60 * 1000;
        const expiresAt = new Date(Math.max(Date.now() + 7 * 24 * 60 * 60 * 1000, culteAt)).toISOString();

        const { error: linkErr } = await supabase.from('worship_form_links').insert({
          service_id: service.id,
          link_type: 'orator',
          token,
          recipient_name: oratorName.trim(),
          recipient_phone: cleanPhone || null,
          is_used: false,
          expires_at: expiresAt,
          sent_at: new Date().toISOString(),
        });
        if (linkErr) throw linkErr;

        openWhatsApp(
          cleanPhone || null,
          buildOratorMessage({ date, time, type }, `${BASE_URL}/#/form-culte/${token}`, oratorName.trim()),
        );
        addToast({ type: 'success', message: 'Culte programmé — WhatsApp ouvert sur le formulaire.' });
      } else {
        addToast({ type: 'success', message: 'Culte programmé.' });
      }

      onCreated();
    } catch (err: any) {
      addToast({ type: 'error', message: err?.message || 'Impossible de programmer le culte' });
    } finally {
      setSaving(null);
    }
  };

  const inputCls = 'w-full rounded-lg bg-white/5 border border-white/10 px-3 py-2.5 text-sm text-cream placeholder-muted/50 focus:outline-none focus:border-accent-400/40 focus:ring-1 focus:ring-accent-400/20 transition-colors';
  const labelCls = 'block text-[11px] font-medium text-muted mb-1';

  return (
    <div className="glass-card rounded-xl border border-accent-400/20 bg-accent-400/[0.03] p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-accent-400">Programmer un culte</p>
          <p className="mt-0.5 text-[11px] text-muted">Le formulaire peut être envoyé à l'orateur dans la foulée.</p>
        </div>
        <button onClick={onCancel} className="text-muted hover:text-cream transition-colors" aria-label="Fermer">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="sm:col-span-2">
          <label className={labelCls}>Type de culte</label>
          <select className={inputCls} value={type} onChange={e => handleTypeChange(e.target.value as WorshipServiceType)}>
            {CULTE_TYPE_GROUPS.map(group => (
              <optgroup key={group.label} label={group.label}>
                {group.types.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Date *</label>
          <input type="date" min={today} className={inputCls} value={date} onChange={e => setDate(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Heure *</label>
          <input type="time" className={inputCls} value={time} onChange={e => setTime(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Orateur</label>
          <input className={inputCls} value={oratorName} onChange={e => setOratorName(e.target.value)} placeholder="Nom du prédicateur" />
        </div>
        <div>
          <label className={labelCls}>WhatsApp de l'orateur</label>
          <input className={inputCls} value={phone} onChange={e => setPhone(e.target.value)} placeholder="09… ou +243…" inputMode="tel" />
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <button
          onClick={() => create(true)}
          disabled={saving !== null}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-green-500/25 bg-green-500/15 px-4 py-2.5 text-sm font-medium text-green-300 transition-colors hover:bg-green-500/25 disabled:opacity-50"
        >
          {saving === 'send' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          Programmer et envoyer
        </button>
        <button
          onClick={() => create(false)}
          disabled={saving !== null}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-medium text-muted transition-colors hover:bg-white/10 hover:text-cream disabled:opacity-50"
        >
          {saving === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calendar className="h-4 w-4" />}
          Programmer seulement
        </button>
      </div>
    </div>
  );
}

/** Inline president order form for admin direct submission */
function AdminOrderForm({
  service, existingItems, onSubmit, onCancel,
}: {
  service: WorshipService;
  existingItems: WorshipOrderItem[];
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const { addToast } = useToast();
  const [saving, setSaving] = useState(false);
  const [presName, setPresName] = useState(service.president_name || '');
  const [items, setItems] = useState<Omit<WorshipOrderItem, 'id' | 'service_id' | 'created_at'>[]>(
    existingItems.length > 0
      ? existingItems.map((it, i) => ({ item_type: it.item_type, custom_label: it.custom_label || '', notes: it.notes || '', duration_minutes: it.duration_minutes, position: i }))
      : [{ item_type: 'louange' as WorshipOrderItemType, custom_label: '', notes: '', duration_minutes: 10, position: 0 }]
  );

  const updateItem = (i: number, field: string, value: any) => {
    const updated = [...items];
    (updated[i] as any)[field] = value;
    setItems(updated);
  };
  const addItem = () => setItems([...items, { item_type: 'louange', custom_label: '', notes: '', duration_minutes: 10, position: items.length }]);
  const removeItem = (i: number) => setItems(items.filter((_, idx) => idx !== i).map((it, idx) => ({ ...it, position: idx })));
  const moveItem = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    const updated = [...items];
    [updated[i], updated[j]] = [updated[j], updated[i]];
    setItems(updated.map((it, idx) => ({ ...it, position: idx })));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      // Delete existing items
      await supabase.from('worship_order_items').delete().eq('service_id', service.id);

      // Insert new items
      if (items.length > 0) {
        const { error } = await supabase.from('worship_order_items').insert(
          items.map(it => ({ ...it, service_id: service.id }))
        );
        if (error) throw error;
      }

      // Update service
      await supabase.from('worship_services').update({ status: 'president_submitted', president_name: presName.trim() || null }).eq('id', service.id);

      addToast({ type: 'success', message: 'Ordre du culte enregistré avec succès !' });
      onSubmit();
    } catch (err: any) {
      addToast({ type: 'error', message: err.message || 'Erreur lors de l\'enregistrement' });
    } finally {
      setSaving(false);
    }
  };

  const totalMin = items.reduce((s, i) => s + (i.duration_minutes || 0), 0);
  const inputCls = 'w-full rounded-lg bg-white/5 border border-white/10 px-3 py-2 text-sm text-cream placeholder-muted/50 focus:outline-none focus:border-purple-400/40 focus:ring-1 focus:ring-purple-400/20 transition-colors';

  return (
    <div className="bg-purple-500/5 rounded-lg p-3.5 border border-purple-500/15 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-[11px] text-purple-400 font-semibold uppercase tracking-wider">Remplir l'ordre du culte</p>
        <button onClick={onCancel} className="text-muted hover:text-cream transition-colors"><X className="h-4 w-4" /></button>
      </div>

      <div><label className="block text-[11px] font-medium text-muted mb-1">Nom du président</label><input className={inputCls} value={presName} onChange={e => setPresName(e.target.value)} placeholder="Nom du président" /></div>

      <div className="space-y-2">
        {items.map((item, i) => (
          <div key={i} className="flex gap-2 items-center bg-white/[0.02] rounded-lg p-2 border border-white/5">
            <div className="flex flex-col gap-0.5 shrink-0">
              <button onClick={() => moveItem(i, -1)} disabled={i === 0} className="text-muted hover:text-cream disabled:opacity-20"><ChevronUp className="h-3 w-3" /></button>
              <button onClick={() => moveItem(i, 1)} disabled={i === items.length - 1} className="text-muted hover:text-cream disabled:opacity-20"><ChevronDown className="h-3 w-3" /></button>
            </div>
            <span className="text-[10px] text-muted w-4 shrink-0">{i + 1}</span>
            <select className={`${inputCls} w-32 shrink-0`} value={item.item_type} onChange={e => updateItem(i, 'item_type', e.target.value)}>
              {ORDER_ITEM_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
            {item.item_type === 'autre' && (
              <input className={`${inputCls} flex-1 min-w-0`} value={item.custom_label ?? ''} onChange={e => updateItem(i, 'custom_label', e.target.value)} placeholder="Label personnalisé" />
            )}
            <input type="number" min={1} className={`${inputCls} w-16 shrink-0 text-center`} value={item.duration_minutes} onChange={e => updateItem(i, 'duration_minutes', parseInt(e.target.value) || 1)} />
            <span className="text-[10px] text-muted shrink-0">min</span>
            <button onClick={() => removeItem(i)} type="button" className="text-red-400/60 hover:text-red-400 shrink-0"><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between">
        <button onClick={addItem} type="button" className="inline-flex items-center gap-1 text-[11px] text-purple-400 hover:text-purple-300 transition-colors"><Plus className="h-3 w-3" /> Ajouter un élément</button>
        <span className="text-[11px] text-muted">Durée totale : <strong className="text-cream">{totalMin} min</strong></span>
      </div>

      <button onClick={handleSave} disabled={saving} className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 text-purple-300 text-sm font-medium transition-colors disabled:opacity-40 border border-purple-500/20">
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        Enregistrer l'ordre du culte
      </button>
    </div>
  );
}

/** Formulaire de recommandation — adressée au département ou à l'orateur. */
function RecommendationComposer({ formId, onDone }: { formId: string; onDone: () => void }) {
  const { user, profile } = useAuth();
  const { addToast } = useToast();
  const [content, setContent] = useState('');
  const [target, setTarget] = useState<RecommendationTarget>('department');
  const [saving, setSaving] = useState(false);

  const authorRole = profile?.is_principal_pastor
    ? 'Pasteur principal'
    : profile?.pastor_category
      ? 'Bureau pastoral'
      : profile?.is_admin
        ? 'Administration'
        : 'Département Média';

  const send = async () => {
    if (!content.trim()) return;
    setSaving(true);
    try {
      const { error } = await supabase.from('worship_form_recommendations').insert({
        form_id: formId,
        author_id: user?.id ?? null,
        author_name: profile?.full_name || user?.email || 'Membre',
        author_role: authorRole,
        target,
        content: content.trim(),
      });
      if (error) throw error;
      setContent('');
      addToast({
        type: 'success',
        message: target === 'orator'
          ? "Recommandation transmise à l'orateur"
          : 'Recommandation ajoutée pour le département',
      });
      onDone();
    } catch (err: any) {
      addToast({
        type: 'error',
        message: String(err?.message || '').includes('worship_form_recommendations')
          ? "Table des recommandations absente — exécuter le script 28 dans Supabase."
          : (err?.message || "Impossible d'envoyer la recommandation"),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-1.5 border-t border-line/15 pt-2">
      <textarea
        rows={2}
        value={content}
        onChange={e => setContent(e.target.value)}
        placeholder="Ajouter une recommandation sur ce message…"
        className="w-full resize-y rounded-md bg-white/5 border border-white/10 px-2.5 py-1.5 text-[12px] text-cream placeholder-muted/50 focus:outline-none focus:border-accent-400/40 transition-colors"
      />
      <div className="flex items-center gap-1.5">
        <select
          value={target}
          onChange={e => setTarget(e.target.value as RecommendationTarget)}
          className="rounded-md bg-white/5 border border-white/10 px-2 py-1 text-[11px] text-cream focus:outline-none focus:border-accent-400/40"
          aria-label="Destinataire de la recommandation"
        >
          <option value="department" className="bg-[#161616]">Au département</option>
          <option value="orator" className="bg-[#161616]">À l'orateur</option>
        </select>
        <button
          onClick={send}
          disabled={saving || !content.trim()}
          className="ml-auto inline-flex items-center gap-1 rounded-md border border-accent-400/25 bg-accent-400/15 px-2.5 py-1.5 text-[11px] font-medium text-accent-300 transition-colors hover:bg-accent-400/25 disabled:opacity-40"
        >
          {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
          Envoyer
        </button>
      </div>
    </div>
  );
}

/** A single, compact service row with ALL actions visible */
function ServiceRow({
  service,
  oratorForm,
  oratorPoints,
  orderItems,
  recommendations,
  oratorLink,
  presidentLink,
  onGenerateLink,
  onRefresh,
}: {
  service: WorshipService;
  oratorForm: WorshipOratorForm | null;
  oratorPoints: WorshipOratorPoint[];
  orderItems: WorshipOrderItem[];
  recommendations: WorshipFormRecommendation[];
  oratorLink: WorshipFormLink | undefined;
  presidentLink: WorshipFormLink | undefined;
  onGenerateLink: (serviceId: string, linkType: 'orator' | 'president', name?: string) => void;
  onRefresh: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [sending, setSending] = useState(false);
  const [editOrator, setEditOrator] = useState(false);
  const [editOrder, setEditOrder] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [processing, setProcessing] = useState(false);
  const { user } = useAuth();
  const { addToast } = useToast();
  const typeCfg = WORSHIP_TYPE_CONFIGS[service.type];
  const accentColor = typeCfg?.color ?? 'text-cream';
  const typeLabel = SERVICE_TYPE_LABELS[service.type] ?? service.type;
  const hasContent = !!oratorForm || orderItems.length > 0;
  const processed = Boolean(oratorForm?.processed_at);

  const linkRoute = (link: Pick<WorshipFormLink, 'link_type'>) => (link.link_type === 'orator' ? 'form-orateur' : 'form-culte');

  const copyLink = async (link: WorshipFormLink) => {
    try {
      await navigator.clipboard.writeText(`${BASE_URL}/#/${linkRoute(link)}/${link.token}`);
    } catch { /* clipboard unavailable */ }
  };

  const sendLinkWA = (link: WorshipFormLink) => {
    const formType = link.link_type === 'orator' ? 'orateur' : 'président';
    const message = `Bonjour ${link.recipient_name || ''},\n\nVoici le lien pour remplir le formulaire ${formType} du culte du ${formatDate(service.date)} :\n\n${BASE_URL}/#/${linkRoute(link)}/${link.token}\n\nCe lien expire dans 7 jours.`;
    openWhatsApp(link.recipient_phone, message);
    void Promise.resolve(
      supabase.from('worship_form_links').update({ sent_at: new Date().toISOString() }).eq('id', link.id),
    ).catch(() => undefined);
  };

  const toggleProcessed = async () => {
    if (!oratorForm) return;
    setProcessing(true);
    const nextAt = processed ? null : new Date().toISOString();
    const { error } = await supabase
      .from('worship_orator_forms')
      .update({ processed_at: nextAt, processed_by: nextAt ? (user?.id ?? null) : null, updated_at: new Date().toISOString() })
      .eq('id', oratorForm.id);
    if (error) {
      addToast({
        type: 'error',
        message: isMissingColumnError(error)
          ? 'Exécutez la migration SQL 20261222 pour activer le suivi de traitement.'
          : (error.message || 'Impossible de mettre à jour le statut.'),
      });
      setProcessing(false);
      return;
    }
    addToast({ type: 'success', message: nextAt ? 'Formulaire marqué comme traité' : 'Formulaire rouvert' });
    setProcessing(false);
    onRefresh();
  };

  const sendProgramWA = () => {
    let message = '';
    if (oratorForm) {
      message += `*FORMULAIRE ORATEUR*\n`;
      message += `Culte: ${formatDate(service.date)} ${formatTime(service.time)}\n`;
      message += `Type: ${typeLabel}\n\n`;
      message += `*Orateur:* ${oratorForm.orator_name || service.orator_name || '-'}\n`;
      if (oratorForm.orator_title) message += `*Fonction:* ${oratorForm.orator_title}\n`;
      if (oratorForm.orator_church) message += `*Assemblée:* ${oratorForm.orator_church}\n`;
      if (oratorForm.orator_phone) message += `*Téléphone / WhatsApp:* ${oratorForm.orator_phone}\n`;
      if (oratorForm.orator_email) message += `*E-mail:* ${oratorForm.orator_email}\n`;
      message += `*Thème:* ${oratorForm.theme || '-'}\n`;
      if (oratorForm.sub_theme) message += `*Sous-thème:* ${oratorForm.sub_theme}\n`;
      const meta: string[] = [];
      if (oratorForm.message_type) meta.push(ORATOR_MESSAGE_TYPE_LABELS[oratorForm.message_type] ?? oratorForm.message_type);
      if (oratorForm.message_language) meta.push(ORATOR_LANGUAGE_LABELS[oratorForm.message_language] ?? oratorForm.message_language);
      if (oratorForm.duration_minutes) meta.push(`${oratorForm.duration_minutes} min`);
      if (meta.length > 0) message += `*Format:* ${meta.join(' · ')}\n`;
      const refs = Array.isArray(oratorForm.bible_references) && oratorForm.bible_references.length > 0
        ? oratorForm.bible_references
        : null;
      if (refs) {
        message += `*Versets bibliques:*\n`;
        refs.forEach((r, i) => {
          message += `${i + 1}. ${r.book} ${r.chapter}:${r.verses}`;
          if (r.text) message += ` — « ${r.text} »`;
          message += '\n';
        });
      } else if (oratorForm.bible_book && oratorForm.bible_chapter && oratorForm.bible_verses) {
        message += `*Verset:* ${oratorForm.bible_book} ${oratorForm.bible_chapter}:${oratorForm.bible_verses}\n`;
      }
      if (oratorPoints.length > 0) {
        message += `\n*Points du message:*\n`;
        oratorPoints.forEach((p, i) => {
          message += `${i + 1}. ${p.title}`;
          if (p.description) message += ` — ${p.description}`;
          message += '\n';
        });
      }
    }
    if (orderItems.length > 0) {
      if (message) message += '\n';
      message += `*ORDRE DU CULTE*\n`;
      message += `Président: ${service.president_name || '-'}\n\n`;
      orderItems.forEach((item, i) => {
        const label = ORDER_ITEM_TYPES.find(t => t.value === item.item_type)?.label || item.item_type;
        message += `${i + 1}. ${item.custom_label || label} (${item.duration_minutes} min)\n`;
        if (item.notes) message += `   Notes: ${item.notes}\n`;
      });
      const total = orderItems.reduce((s, i) => s + (i.duration_minutes || 0), 0);
      message += `\n*Durée totale:* ${total} min`;
    }
    if (!message) return;
    setSending(true);
    openWhatsApp(null, message);
    setTimeout(() => setSending(false), 1500);
  };

  return (
    <div className="glass-card rounded-xl overflow-hidden transition-colors hover:bg-white/[0.04]">
      {/* ── Header: type + date/time + status ── */}
      <div className="p-3.5 sm:p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`inline-block h-2.5 w-2.5 rounded-full shrink-0 ${accentColor.replace('text-', 'bg-').replace('300', '400')}`} />
            <h4 className={`text-sm font-semibold truncate ${accentColor}`}>{typeLabel}</h4>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {service.is_delayed && service.delayed_minutes > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-red-500/20 text-red-300 flex items-center gap-0.5">
                <AlertTriangle className="h-2.5 w-2.5" /> +{service.delayed_minutes} min
              </span>
            )}
            {service.form_deadline_at && <DeadlineChip deadlineAt={service.form_deadline_at} />}
            {oratorForm ? (
              <>
                <span className="inline-flex items-center gap-1 rounded-full bg-green-500/15 px-2 py-0.5 text-[10px] font-medium text-green-300">
                  <CheckCircle className="h-2.5 w-2.5" /> Formulaire reçu
                </span>
                {(oratorForm.edit_count ?? 0) > 0 && (
                  <span
                    className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300"
                    title={`Modifié ${oratorForm.edit_count} fois après l'envoi initial`}
                  >
                    <RefreshCw className="h-2.5 w-2.5" /> Modifié{(oratorForm.edit_count ?? 0) > 1 ? ` ×${oratorForm.edit_count}` : ''}
                  </span>
                )}
                {processed ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                    <CheckCircle className="h-2.5 w-2.5" /> Traité
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300/90">
                    <Timer className="h-2.5 w-2.5" /> À traiter
                  </span>
                )}
              </>
            ) : oratorLink?.sent_at ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-400/15 px-2 py-0.5 text-[10px] font-medium text-accent-300">
                <Send className="h-2.5 w-2.5" /> Envoyé
              </span>
            ) : null}
            <StatusBadge status={service.status} />
          </div>
        </div>

        {/* Date / time / people */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
          <span className="inline-flex items-center gap-1"><Calendar className="h-3.5 w-3.5" />{formatDate(service.date)}</span>
          <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{formatTime(service.time)}{typeCfg?.endTime ? `–${typeCfg.endTime}` : ''}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div className="flex items-center gap-2 rounded-lg bg-accent-400/5 border border-accent-400/10 px-3 py-2">
            <Mic className={`h-4 w-4 shrink-0 ${accentColor}`} />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] uppercase tracking-wider text-muted">Orateur</p>
              <p className={`text-sm font-medium truncate ${oratorForm ? 'text-green-300' : accentColor}`}>
                {service.orator_name ?? 'En attente'}
              </p>
            </div>
            {oratorForm && <CheckCircle className="h-3.5 w-3.5 text-green-400 shrink-0" />}
            <button onClick={() => { setSendOpen(false); setEditOrator(v => !v); }} className="ml-auto p-1 rounded-md hover:bg-white/10 text-muted hover:text-amber-300 transition-colors shrink-0" title="Remplir directement le formulaire orateur">
              <Edit3 className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-2 rounded-lg bg-purple-500/5 border border-purple-500/10 px-3 py-2">
            <Users className="h-4 w-4 text-purple-400 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] uppercase tracking-wider text-muted">Président</p>
              <p className={`text-sm font-medium truncate ${orderItems.length > 0 ? 'text-green-300' : 'text-purple-300'}`}>
                {service.president_name ?? 'En attente'}
              </p>
            </div>
            {orderItems.length > 0 && <CheckCircle className="h-3.5 w-3.5 text-green-400 shrink-0" />}
            <button onClick={() => setEditOrder(!editOrder)} className="ml-auto p-1 rounded-md hover:bg-white/10 text-muted hover:text-purple-300 transition-colors shrink-0" title="Remplir directement l'ordre du culte">
              <Edit3 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* ── Quick actions — always visible ── */}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {/* Orator: envoi du formulaire au prédicateur */}
          <button
            onClick={() => { setEditOrator(false); setSendOpen(v => !v); }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-accent-400/15 hover:bg-accent-400/25 text-accent-300 text-[11px] font-medium transition-colors border border-accent-400/25"
            title={oratorForm ? 'Renvoyer le lien pour modifier le formulaire' : "Envoyer le formulaire au prédicateur"}
          >
            <Send className="h-3 w-3" />
            {oratorForm ? 'Partager le lien' : oratorLink?.sent_at ? 'Renvoyer au prédicateur' : 'Envoyer au prédicateur'}
          </button>
          {oratorLink && (
            <button onClick={() => copyLink(oratorLink)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-muted hover:text-cream text-[11px] transition-colors border border-white/10" title="Copier le lien du formulaire orateur">
              <Copy className="h-3 w-3" /> Lien orateur
            </button>
          )}

          {/* President link actions */}
          {presidentLink ? (
            <>
              <button onClick={() => copyLink(presidentLink)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-muted hover:text-cream text-[11px] transition-colors border border-white/10" title="Copier le lien président">
                <Copy className="h-3 w-3" /> Lien président
              </button>
              <button onClick={() => sendLinkWA(presidentLink)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-green-500/10 hover:bg-green-500/20 text-green-400/70 hover:text-green-400 text-[11px] transition-colors border border-green-500/15" title="Envoyer par WhatsApp">
                <Send className="h-3 w-3" /> WA président
              </button>
            </>
          ) : (
            <button onClick={() => onGenerateLink(service.id, 'president', service.president_name || undefined)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 text-[11px] transition-colors border border-purple-500/15" title="Générer le lien président">
              <RefreshCw className="h-3 w-3" /> Créer lien président
            </button>
          )}

          {/* Send full program via WhatsApp */}
          {hasContent && (
            <button
              onClick={sendProgramWA}
              disabled={sending}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-[11px] transition-colors border border-emerald-500/15 disabled:opacity-50"
              title="Envoyer le programme complet par WhatsApp"
            >
              <MessageSquare className="h-3 w-3" /> {sending ? 'Envoi...' : 'Programme WA'}
            </button>
          )}

          {/* Preview form */}
          <button
            onClick={() => {
              const link = oratorLink || presidentLink;
              if (!link) return;
              window.open(`/#/${linkRoute(link)}/${link.token}`, '_blank', 'noopener,noreferrer');
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 text-[11px] transition-colors border border-blue-500/15" title="Prévisualiser le formulaire" disabled={!oratorLink && !presidentLink}
          >
            <Eye className="h-3 w-3" /> Aperçu
          </button>
        </div>

        {/* Expand toggle for form details */}
        {(oratorForm || orderItems.length > 0) && (
          <button
            onClick={() => setExpanded(!expanded)}
            className="flex items-center gap-1.5 text-[11px] text-accent-400 hover:text-accent-300 transition-colors w-full justify-center pt-0.5"
          >
            <ChevronDown className={`h-3 w-3 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
            {expanded
              ? 'Masquer le détail'
              : `Voir le contenu du formulaire${recommendations.length > 0 ? ` · ${recommendations.length} reco.` : ''}`}
          </button>
        )}
      </div>

      {/* ── Admin inline: Orator form ── */}
      {editOrator && (
        <div className="border-t border-amber-500/15 px-3.5 sm:px-4 py-3 bg-amber-500/[0.02]">
          <AdminOratorForm
            service={service}
            existingForm={oratorForm}
            onSubmit={() => { setEditOrator(false); onRefresh(); }}
            onCancel={() => setEditOrator(false)}
          />
        </div>
      )}

      {/* ── Envoi au prédicateur ── */}
      {sendOpen && (
        <SendOratorPanel
          service={service}
          link={oratorLink}
          onDone={() => { setSendOpen(false); onRefresh(); }}
          onCancel={() => setSendOpen(false)}
        />
      )}

      {/* ── Admin inline: President order form ── */}
      {editOrder && (
        <div className="border-t border-purple-500/15 px-3.5 sm:px-4 py-3 bg-purple-500/[0.02]">
          <AdminOrderForm
            service={service}
            existingItems={orderItems}
            onSubmit={() => { setEditOrder(false); onRefresh(); }}
            onCancel={() => setEditOrder(false)}
          />
        </div>
      )}

      {/* ── Expanded: form content (read-only view) ── */}
      {expanded && !editOrator && !editOrder && (
        <div className="border-t border-white/5 px-3.5 sm:px-4 py-3 space-y-3 bg-white/[0.02]">
          {oratorForm && (
            <div className="bg-amber-500/5 rounded-lg p-3 border border-amber-500/10 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[10px] text-amber-400 font-medium uppercase tracking-wider">Formulaire Orateur</p>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => printOratorSheet(service, oratorForm, oratorPoints)}
                    className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] text-muted hover:text-cream transition-colors"
                    title="Imprimer la fiche orateur (PDF)"
                  >
                    <Printer className="h-3 w-3" /> Imprimer / PDF
                  </button>
                  <button
                    onClick={toggleProcessed}
                    disabled={processing}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium transition-colors disabled:opacity-50 border ${processed ? 'border-white/10 bg-white/5 text-muted hover:text-cream' : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'}`}
                    title={processed ? 'Rouvrir le formulaire (non traité)' : 'Marquer comme traité'}
                  >
                    {processing ? <Loader2 className="h-3 w-3 animate-spin" /> : processed ? <RefreshCw className="h-3 w-3" /> : <CheckCircle className="h-3 w-3" />}
                    {processed ? 'Rouvrir' : 'Marquer traité'}
                  </button>
                </div>
              </div>

              <p className="text-sm font-medium text-cream">{oratorForm.theme}</p>
              {oratorForm.sub_theme && <p className="text-xs text-cream/70">Sous-thème : {oratorForm.sub_theme}</p>}

              {(oratorForm.message_type || oratorForm.message_language || oratorForm.duration_minutes) && (
                <div className="flex flex-wrap gap-1.5">
                  {oratorForm.message_type && (
                    <span className="rounded-full bg-white/5 border border-white/10 px-2 py-0.5 text-[10px] text-cream/80">{ORATOR_MESSAGE_TYPE_LABELS[oratorForm.message_type] ?? oratorForm.message_type}</span>
                  )}
                  {oratorForm.message_language && (
                    <span className="rounded-full bg-white/5 border border-white/10 px-2 py-0.5 text-[10px] text-cream/80">{ORATOR_LANGUAGE_LABELS[oratorForm.message_language] ?? oratorForm.message_language}</span>
                  )}
                  {oratorForm.duration_minutes ? (
                    <span className="rounded-full bg-white/5 border border-white/10 px-2 py-0.5 text-[10px] text-cream/80">{oratorForm.duration_minutes} min</span>
                  ) : null}
                </div>
              )}

              {(oratorForm.orator_title || oratorForm.orator_church || oratorForm.orator_phone || oratorForm.orator_email) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] text-muted">
                  {oratorForm.orator_title && <span><span className="text-cream/60">Fonction :</span> {oratorForm.orator_title}</span>}
                  {oratorForm.orator_church && <span><span className="text-cream/60">Assemblée :</span> {oratorForm.orator_church}</span>}
                  {oratorForm.orator_phone && <span><span className="text-cream/60">Tél. / WhatsApp :</span> {oratorForm.orator_phone}</span>}
                  {oratorForm.orator_email && <span><span className="text-cream/60">E-mail :</span> {oratorForm.orator_email}</span>}
                </div>
              )}

              {Array.isArray(oratorForm.bible_references) && oratorForm.bible_references.length > 0 ? (
                <ul className="space-y-1">
                  {oratorForm.bible_references.map((r, i) => (
                    <li key={`${r.book}-${r.chapter}-${r.verses}-${i}`} className="text-xs text-muted">
                      <span className="inline-flex items-center gap-1 font-medium text-cream/85">
                        <BookOpen className="h-3 w-3" />{r.book} {r.chapter}:{r.verses}
                      </span>
                      {r.text ? <span className="block pl-4 text-[11px] italic text-cream/60 leading-relaxed">{r.text}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : oratorForm.bible_book && oratorForm.bible_chapter && oratorForm.bible_verses ? (
                <p className="text-xs text-muted flex items-center gap-1">
                  <BookOpen className="h-3 w-3" />
                  {oratorForm.bible_book} {oratorForm.bible_chapter}:{oratorForm.bible_verses}
                </p>
              ) : null}

              {(oratorForm.edit_count ?? 0) > 0 && (
                <p className="text-[10px] text-amber-300/80">
                  Modifié {oratorForm.edit_count} fois après l'envoi initial
                  {oratorForm.first_submitted_at ? ` (1er envoi le ${new Date(oratorForm.first_submitted_at).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })})` : ''}
                  {oratorForm.processed_at ? ` · traité le ${new Date(oratorForm.processed_at).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })}` : ''}.
                </p>
              )}

              {oratorPoints.length > 0 && (
                <ul className="mt-1.5 space-y-1">
                  {oratorPoints.map(p => (
                    <li key={p.id} className="text-[11px] text-muted">
                      <span className="text-cream/80 font-medium">{p.title}</span>
                      {p.description && <span className="ml-1">— {p.description}</span>}
                    </li>
                  ))}
                </ul>
              )}

              {oratorForm.summary && (
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted/70 mb-0.5">Résumé</p>
                  <p className="text-[11px] text-cream/75 whitespace-pre-wrap leading-relaxed">{oratorForm.summary}</p>
                </div>
              )}
              {oratorForm.remarks && (
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted/70 mb-0.5">Remarques</p>
                  <p className="text-[11px] text-cream/75 whitespace-pre-wrap leading-relaxed">{oratorForm.remarks}</p>
                </div>
              )}
            </div>
          )}

          {oratorForm && (
            <div className="rounded-lg border border-line/20 bg-white/[0.02] p-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-medium uppercase tracking-wider text-muted/70">Recommandations</p>
                <span className="text-[10px] text-muted">{recommendations.length}</span>
              </div>

              {recommendations.length > 0 ? (
                <ul className="space-y-2">
                  {recommendations.map(r => (
                    <li key={r.id} className="text-[11px] leading-relaxed">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-muted">
                        <span className="font-medium text-cream/80">{r.author_name}</span>
                        {r.author_role && <span>· {r.author_role}</span>}
                        <span>· {new Date(r.created_at).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })}</span>
                        {r.acknowledged_at && (
                          <span className="text-emerald-400/80" title="L'orateur a pris connaissance de cette recommandation">
                            · Lu le {new Date(r.acknowledged_at).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })}
                          </span>
                        )}
                        <span className={`ml-auto rounded-full px-1.5 py-0.5 ${r.target === 'orator' ? 'bg-blue-500/15 text-blue-300' : 'bg-accent-400/15 text-accent-300'}`}>
                          {r.target === 'orator' ? 'À l’orateur' : 'Département'}
                        </span>
                      </div>
                      <p className="mt-0.5 whitespace-pre-wrap text-cream/75">{r.content}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[11px] text-muted/70">Aucune recommandation pour l'instant.</p>
              )}

              <RecommendationComposer formId={oratorForm.id} onDone={onRefresh} />
            </div>
          )}

          {orderItems.length > 0 && (
            <div className="bg-purple-500/5 rounded-lg p-3 border border-purple-500/10 space-y-1.5">
              <p className="text-[10px] text-purple-400 font-medium uppercase tracking-wider">Ordre du Culte</p>
              {orderItems.map((item, i) => {
                const label = ORDER_ITEM_TYPES.find(t => t.value === item.item_type)?.label || item.item_type;
                return (
                  <div key={item.id} className="flex items-center justify-between text-[11px]">
                    <span className="text-cream/80"><span className="text-muted mr-1">{i + 1}.</span>{item.custom_label || label}</span>
                    <span className="text-muted">{item.duration_minutes} min</span>
                  </div>
                );
              })}
              <p className="text-[10px] text-muted pt-1 border-t border-purple-500/10">
                Durée totale : {orderItems.reduce((s, i) => s + (i.duration_minutes || 0), 0)} min
              </p>
            </div>
          )}

          {!oratorForm && orderItems.length === 0 && (
            <div className="text-center py-3">
              <Info className="h-5 w-5 text-muted/40 mx-auto mb-1.5" />
              <p className="text-xs text-muted">Aucun formulaire soumis pour ce culte</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component — Centre Média et Communication
// ---------------------------------------------------------------------------

export function MediaCenterSection({ accentColor }: { accentColor?: string }) {
  const { addToast } = useToast();

  const [services, setServices] = useState<WorshipService[]>([]);
  const [oratorForms, setOratorForms] = useState<Record<string, { form: WorshipOratorForm; points: WorshipOratorPoint[] }>>({});
  const [orderItemsMap, setOrderItemsMap] = useState<Record<string, WorshipOrderItem[]>>({});
  const [recommendationsMap, setRecommendationsMap] = useState<Record<string, WorshipFormRecommendation[]>>({});
  const [formLinks, setFormLinks] = useState<WorshipFormLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);

  // ── Department communications inbox ──
  const [deptMessages, setDeptMessages] = useState<any[]>([]);
  const [showInbox, setShowInbox] = useState(false);

  // ── Programmation d'un culte ──
  const [showSchedule, setShowSchedule] = useState(false);

  // -----------------------------------------------------------------------
  // Fetch — optimized: batch links, parallel forms/orders per service
  // -----------------------------------------------------------------------
  const fetchServices = useCallback(async () => {
    setLoading(true);
    setTableMissing(false);

    try {
      const today = new Date().toISOString().split('T')[0];

      const { data, error } = await supabase
        .from('worship_services')
        .select('id,date,time,type,orator_name,president_name,status,notes,created_by,is_delayed,delayed_at,delayed_minutes,created_at,updated_at')
        .gte('date', today)
        .order('date', { ascending: true })
        .order('time', { ascending: true });

      if (error) {
        if (isTableNotFoundError(error)) { setTableMissing(true); }
        else { addToast?.({ type: 'error', message: 'Impossible de charger le programme.' }); }
        setServices([]);
        return;
      }

      const svcs = enrichServicesWithDeadlines((data ?? []) as WorshipService[]);
      setServices(svcs);

      // Batch: fetch ALL links at once
      const [linksRes] = await Promise.allSettled([
        supabase.from('worship_form_links').select('*').order('created_at', { ascending: false }).limit(200),
      ]);
      const allLinks = (linksRes.status === 'fulfilled' && linksRes.value.data) ? (linksRes.value.data as WorshipFormLink[]) : [];
      setFormLinks(allLinks);

      // Parallel: fetch forms + orders for ALL services at once (batch by service ids)
      if (svcs.length > 0) {
        const svcIds = svcs.map(s => s.id);

        const [formsRes, ordersRes, pointsRes, recosRes] = await Promise.allSettled([
          supabase.from('worship_orator_forms').select('*').in('service_id', svcIds),
          supabase.from('worship_order_items').select('*').in('service_id', svcIds).order('position'),
          supabase.from('worship_orator_points').select('*'),
          supabase.from('worship_form_recommendations').select('*').order('created_at', { ascending: true }).limit(300),
        ]);

        const forms = (formsRes.status === 'fulfilled' && formsRes.value.data) ? (formsRes.value.data as WorshipOratorForm[]) : [];
        const orders = (ordersRes.status === 'fulfilled' && ordersRes.value.data) ? (ordersRes.value.data as WorshipOrderItem[]) : [];
        const allPoints = (pointsRes.status === 'fulfilled' && pointsRes.value.data) ? (pointsRes.value.data as WorshipOratorPoint[]) : [];
        const allRecos = (recosRes.status === 'fulfilled' && recosRes.value.data) ? (recosRes.value.data as WorshipFormRecommendation[]) : [];

        const recosByForm: Record<string, WorshipFormRecommendation[]> = {};
        allRecos.forEach(r => {
          if (!recosByForm[r.form_id]) recosByForm[r.form_id] = [];
          recosByForm[r.form_id].push(r);
        });
        setRecommendationsMap(recosByForm);

        // Map forms by service_id
        const formsByService: Record<string, WorshipOratorForm> = {};
        forms.forEach(f => { formsByService[f.service_id] = f; });

        // Map points by form_id
        const pointsByForm: Record<string, WorshipOratorPoint[]> = {};
        allPoints.forEach(p => {
          if (!pointsByForm[p.form_id]) pointsByForm[p.form_id] = [];
          pointsByForm[p.form_id].push(p);
        });

        // Build oratorForms map
        const newOratorForms: Record<string, { form: WorshipOratorForm; points: WorshipOratorPoint[] }> = {};
        svcs.forEach(svc => {
          const form = formsByService[svc.id];
          if (form) {
            newOratorForms[svc.id] = {
              form,
              points: (pointsByForm[form.id] || []).sort((a, b) => a.position - b.position),
            };
          }
        });
        setOratorForms(newOratorForms);

        // Build orderItems map
        const newOrderItems: Record<string, WorshipOrderItem[]> = {};
        orders.forEach(item => {
          if (!newOrderItems[item.service_id]) newOrderItems[item.service_id] = [];
          newOrderItems[item.service_id].push(item);
        });
        setOrderItemsMap(newOrderItems);
      }
    } catch (err) {
      console.error('[MediaCenter] unexpected error:', err);
      addToast?.({ type: 'error', message: 'Erreur lors du chargement du programme.' });
      setServices([]);
    } finally {
      setLoading(false);
    }

    // Fetch department communications sent to media/communication
    try {
      const { data: commData } = await supabase
        .from('department_communications')
        .select('id, title, content, priority, sender_dept:departments!sender_department_id(name), created_at, is_read')
        .order('created_at', { ascending: false })
        .limit(20);
      setDeptMessages(commData || []);
    } catch {
      // Table may not exist yet - that's OK
    }
  }, [addToast]);

  useEffect(() => { fetchServices(); }, [fetchServices]);

  // -----------------------------------------------------------------------
  // Generate link
  // -----------------------------------------------------------------------
  const handleGenerateLink = async (serviceId: string, linkType: 'orator' | 'president', name?: string) => {
    try {
      const token = generateToken();
      // Supprimer d'abord tout lien existant pour ce service/type, puis inserer
      await supabase.from('worship_form_links').delete().eq('service_id', serviceId).eq('link_type', linkType);
      const { error } = await supabase.from('worship_form_links').insert({
        service_id: serviceId, link_type: linkType, token,
        recipient_name: name || null, recipient_phone: null,
        is_used: false, sent_at: null,
      });

      if (error) throw error;
      addToast?.({ type: 'success', message: `Lien ${linkType === 'orator' ? 'orateur' : 'président'} généré` });
      fetchServices(); // refresh to pick up new link
    } catch (err: any) {
      addToast?.({ type: 'error', message: err.message || 'Erreur lors de la génération du lien' });
    }
  };

  // -----------------------------------------------------------------------
  // Group services
  // -----------------------------------------------------------------------
  const weeklyServices = services.filter(s => (WEEKLY_TYPES as readonly string[]).includes(s.type));
  const specialServices = services.filter(s => !(WEEKLY_TYPES as readonly string[]).includes(s.type));

  const groupedWeekly = WEEKLY_TYPES
    .map(type => ({ type, label: SERVICE_TYPE_LABELS[type] ?? type, items: weeklyServices.filter(s => s.type === type) }))
    .filter(g => g.items.length > 0);

  const specialTypes = Array.from(new Set(specialServices.map(s => s.type)));
  const groupedSpecial = specialTypes
    .map(type => ({ type, label: SERVICE_TYPE_LABELS[type] ?? type, items: specialServices.filter(s => s.type === type) }));

  const linksForService = (svcId: string, type: 'orator' | 'president') =>
    formLinks.find(l => l.service_id === svcId && l.link_type === type);

  // -----------------------------------------------------------------------
  // Render
  // -----------------------------------------------------------------------
  // Ne pas démonter la liste lors d'un rafraîchissement : sinon le détail
  // ouvert (et la saisie d'une recommandation) se referme après chaque envoi.
  if (loading && services.length === 0) {
    return (
      <div className="glass-card rounded-xl p-6 flex flex-col items-center justify-center gap-3 text-muted">
        <Loader2 className="h-6 w-6 animate-spin" />
        <span className="text-sm">Chargement du programme…</span>
      </div>
    );
  }

  if (tableMissing) {
    return (
      <div className="glass-card rounded-xl p-6 flex flex-col items-center justify-center gap-3 text-muted">
        <Info className="h-6 w-6" />
        <span className="text-sm">Module en cours de configuration</span>
      </div>
    );
  }

  const renderGroup = (group: { type: string; label: string; items: WorshipService[] }) => (
    <div key={group.type} className="space-y-2.5">
      <div className="flex items-center gap-2 pt-1">
        <span className={`inline-block h-2 w-2 rounded-full ${WORSHIP_TYPE_CONFIGS[group.type as WorshipServiceType]?.color.replace('text-', 'bg-').replace('300', '400') ?? 'bg-cream'}`} />
        <span className={`text-xs font-medium uppercase tracking-wider ${WORSHIP_TYPE_CONFIGS[group.type as WorshipServiceType]?.color ?? 'text-cream'}`}>{group.label}</span>
        <span className="text-[10px] text-muted">{group.items.length} culte{group.items.length > 1 ? 's' : ''}</span>
      </div>
      {group.items.map(svc => (
        <ServiceRow
          key={svc.id}
          service={svc}
          oratorForm={oratorForms[svc.id]?.form ?? null}
          oratorPoints={oratorForms[svc.id]?.points ?? []}
          orderItems={orderItemsMap[svc.id] ?? []}
          recommendations={recommendationsMap[oratorForms[svc.id]?.form.id ?? ''] ?? []}
          oratorLink={linksForService(svc.id, 'orator')}
          presidentLink={linksForService(svc.id, 'president')}
          onGenerateLink={handleGenerateLink}
          onRefresh={fetchServices}
        />
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MonitorPlay className={`h-5 w-5 ${accentColor ?? 'text-cream'}`} />
          <h3 className="text-base font-semibold text-cream">Centre Média et Communication</h3>
          <span className="text-[10px] text-muted ml-1">Planification complète des cultes</span>
        </div>
        <button
          onClick={() => setShowSchedule(v => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-accent-400/25 bg-accent-400/15 px-3 py-1.5 text-[11px] font-medium text-accent-300 transition-colors hover:bg-accent-400/25"
        >
          <Plus className="h-3.5 w-3.5" />
          Programmer un culte
        </button>
      </div>

      {showSchedule && (
        <ScheduleServicePanel
          onCreated={() => { setShowSchedule(false); fetchServices(); }}
          onCancel={() => setShowSchedule(false)}
        />
      )}

      {/* Stats bar */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {[
          { label: 'Cultes à venir', value: services.length, icon: Calendar, color: 'text-blue-400' },
          { label: 'Formulaires remplis', value: Object.keys(oratorForms).length, icon: CheckCircle, color: 'text-green-400' },
          { label: 'À traiter', value: Object.values(oratorForms).filter(f => !f.form.processed_at).length, icon: Timer, color: 'text-amber-400' },
          { label: 'Ordres créés', value: Object.keys(orderItemsMap).filter(k => orderItemsMap[k].length > 0).length, icon: BookOpen, color: 'text-purple-400' },
          { label: 'Liens générés', value: formLinks.length, icon: Send, color: 'text-amber-400' },
        ].map(stat => (
          <div key={stat.label} className="glass-card rounded-lg px-3 py-2.5 flex items-center gap-2.5">
            <stat.icon className={`h-4 w-4 ${stat.color} shrink-0`} />
            <div>
              <p className={`text-lg font-bold ${stat.color}`}>{stat.value}</p>
              <p className="text-[10px] text-muted leading-tight">{stat.label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Weekly programme */}
      {groupedWeekly.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-cream/60" />
            <span className="text-sm font-medium text-cream/80">Programme hebdomadaire</span>
          </div>
          {groupedWeekly.map(renderGroup)}
        </div>
      )}

      {/* Special events */}
      {groupedSpecial.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 text-cream/60" />
            <span className="text-sm font-medium text-cream/80">Événements spéciaux</span>
          </div>
          {groupedSpecial.map(renderGroup)}
        </div>
      )}

      {/* Empty state */}
      {services.length === 0 && (
        <div className="glass-card rounded-xl p-6 flex flex-col items-center justify-center gap-3 text-muted">
          <Calendar className="h-8 w-8 opacity-40" />
          <span className="text-sm">Aucun culte à venir</span>
          <span className="text-xs text-muted/60 text-center">
            Programmez un culte pour envoyer le formulaire à l'orateur.
          </span>
          <button
            onClick={() => setShowSchedule(true)}
            className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-accent-400/25 bg-accent-400/15 px-3 py-1.5 text-[11px] font-medium text-accent-300 transition-colors hover:bg-accent-400/25"
          >
            <Plus className="h-3.5 w-3.5" />
            Programmer un culte
          </button>
        </div>
      )}

      {/* Department Communications Inbox */}
      <div className="glass-card rounded-xl overflow-hidden">
        <button
          onClick={() => setShowInbox(!showInbox)}
          className="w-full p-4 flex items-center justify-between hover:bg-white/3 transition-colors"
        >
          <div className="flex items-center gap-2.5">
            <MessageSquare className="h-4.5 w-4.5 text-cyan-400" />
            <span className="text-sm font-medium text-cream">Communications des départements</span>
            {deptMessages.filter(m => !m.is_read).length > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/20 text-cyan-300">
                {deptMessages.filter(m => !m.is_read).length} nouveau{deptMessages.filter(m => !m.is_read).length > 1 ? 'x' : ''}
              </span>
            )}
          </div>
          <ChevronDown className={`h-4 w-4 text-muted transition-transform ${showInbox ? 'rotate-180' : ''}`} />
        </button>
        {showInbox && (
          <div className="border-t border-line/30 p-4 space-y-3 max-h-96 overflow-y-auto">
            {deptMessages.length === 0 ? (
              <div className="text-center py-6">
                <MessageSquare className="w-8 h-8 mx-auto mb-2 text-muted/40" />
                <p className="text-muted text-sm">Aucune communication reçue</p>
                <p className="text-muted/60 text-xs mt-1">Les messages des autres départements apparaîtront ici.</p>
              </div>
            ) : (
              deptMessages.map((msg: any) => (
                <div
                  key={msg.id}
                  className={`rounded-xl p-3 border transition-colors ${!msg.is_read ? 'bg-cyan-500/5 border-cyan-500/20' : 'bg-white/2 border-line/20'}`}
                >
                  <div className="flex items-start justify-between gap-2 mb-1">
                    <div className="flex items-center gap-2">
                      {!msg.is_read && <span className="h-2 w-2 rounded-full bg-cyan-400 shrink-0" />}
                      <p className="text-sm font-medium text-cream">{msg.title}</p>
                    </div>
                    <span className="text-[10px] text-muted shrink-0">
                      {new Date(msg.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}
                    </span>
                  </div>
                  {msg.sender_dept && (
                    <p className="text-[10px] text-cyan-400/70 mb-1">De: {msg.sender_dept.name}</p>
                  )}
                  <p className="text-xs text-cream/70 line-clamp-3">{msg.content}</p>
                  {msg.priority === 'urgent' && (
                    <span className="inline-flex items-center gap-1 mt-1.5 text-[10px] text-red-400 font-medium">
                      <AlertTriangle className="w-3 h-3" /> Urgent
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}