import { useState, useEffect, useCallback, useMemo, type CSSProperties, type ReactNode } from 'react';
import {
  loadWorshipForm,
  submitWorshipOratorForm,
  acknowledgeOratorRecommendation,
} from '../lib/publicForms';
import { fetchBook } from '../lib/verseDay';
import { BIBLE_INDEX, findBook, type BibleBookIndex } from '../lib/bibleIndex';
import { openWhatsApp } from '../lib/whatsapp';
import {
  ORATOR_LANGUAGE_LABELS,
  ORATOR_MESSAGE_TYPE_LABELS,
  type WorshipFormLink,
  type WorshipService,
  type WorshipOratorForm,
  type WorshipOratorPoint,
  type WorshipFormRecommendation,
  type OratorBibleReference,
  type OratorMessageLanguage,
  type OratorMessageType,
} from '../types';

const LOGO_URL = 'https://la-conquete-eec.pages.dev/logo-conquete.png';
const CHURCH_PHOTO = 'https://la-conquete-eec.pages.dev/church-photo-2.webp';
const CHURCH_NAME = 'Église Évangélique La Conquête';
const DRAFT_PREFIX = 'lc_orator_draft_';
const MAX_VERSES = 30;
const MAX_POINTS = 20;

const SERVICE_TYPE_LABELS: Record<string, string> = {
  enseignement_priere: "Culte d'enseignement et prière",
  jeune_priere: 'Culte de jeûne et prière',
  jeune_gen_espoir: 'Génération Espoir',
  adoration_louange: "Culte d'adoration et louange",
  seminaire: 'Séminaire',
  veillee: 'Veillée',
  culte_special: 'Culte spécial',
  conference: 'Conférence',
  exposition: 'Exposition',
  retraite: 'Retraite',
  autre: 'Culte',
};

/* CSS keyframes injected once */
const ANIM_STYLE_ID = 'form-orateur-anim-style';
if (typeof document !== 'undefined' && !document.getElementById(ANIM_STYLE_ID)) {
  const s = document.createElement('style');
  s.id = ANIM_STYLE_ID;
  s.textContent = `
    @keyframes fo-fadeUp { from { opacity:0; transform:translateY(24px); } to { opacity:1; transform:translateY(0); } }
    @keyframes fo-fadeIn { from { opacity:0; } to { opacity:1; } }
    @keyframes fo-scaleIn { from { opacity:0; transform:scale(.92); } to { opacity:1; transform:scale(1); } }
    @keyframes fo-pulseGlow { 0%,100%{box-shadow:0 0 20px rgba(212,168,67,.15)} 50%{box-shadow:0 0 40px rgba(212,168,67,.3)} }
    @keyframes fo-float { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-6px)} }
    @keyframes fo-slideDown { from{opacity:0;transform:translateY(-12px)} to{opacity:1;transform:translateY(0)} }
    @keyframes fo-borderGlow { 0%,100%{border-color:rgba(212,168,67,.18)} 50%{border-color:rgba(212,168,67,.38)} }
    .fo-fade-up { animation: fo-fadeUp .7s cubic-bezier(.22,1,.36,1) both; }
    .fo-fade-in { animation: fo-fadeIn .6s ease both; }
    .fo-scale-in { animation: fo-scaleIn .5s cubic-bezier(.22,1,.36,1) both; }
    .fo-float { animation: fo-float 4s ease-in-out infinite; }
    .fo-slide-down { animation: fo-slideDown .5s ease both; }
    .fo-stagger-1 { animation-delay: .08s; }
    .fo-stagger-2 { animation-delay: .16s; }
    .fo-stagger-3 { animation-delay: .24s; }
    .fo-stagger-4 { animation-delay: .32s; }
    .fo-stagger-5 { animation-delay: .40s; }
    .fo-stagger-6 { animation-delay: .48s; }
    .fo-stagger-7 { animation-delay: .56s; }
    .fo-stagger-8 { animation-delay: .64s; }
    .fo-input-focus { transition: all .25s cubic-bezier(.22,1,.36,1); }
    .fo-input-focus:focus { border-color: rgba(212,168,67,.5) !important; box-shadow: 0 0 0 3px rgba(212,168,67,.1); }
    .fo-btn-press { transition: all .2s cubic-bezier(.22,1,.36,1); }
    .fo-btn-press:active { transform: scale(.97); }
  `;
  document.head.appendChild(s);
}

/* ═══════════════════════════════════════════════════════════════════
   Branded Orator Form Page — accessible via #/form-orateur/{token}
   V2 : fiche complète, versets structurés avec aperçu Louis Segond,
   brouillon automatique, récapitulatif avant envoi, modification
   possible jusqu'à la date limite puis lecture seule.
   ═══════════════════════════════════════════════════════════════════ */

interface Props { token: string; }

const INPUT_STYLE: CSSProperties = {
  background: 'rgba(255,255,255,.04)',
  border: '1.5px solid rgba(255,255,255,.1)',
  color: '#F7F3EE',
};
const INPUT_ERROR_STYLE: CSSProperties = {
  ...INPUT_STYLE,
  borderColor: 'rgba(248,113,113,.55)',
};
const OPTION_STYLE: CSSProperties = { background: '#0F2147', color: '#F7F3EE' };

/* ── Helpers ── */
function formatDateFr(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const weekdays = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
  const date = new Date(y, m - 1, d);
  return `${weekdays[date.getDay()]} ${d} ${months[m - 1]} ${y}`;
}

function formatDateTimeFr(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const date = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return `${date} à ${time}`;
}

function formatSavedTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function formatRemaining(ms: number): string {
  if (ms <= 0) return 'Délai expiré';
  const totalMin = Math.floor(ms / 60000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `${days} j ${hours} h restantes`;
  if (hours > 0) return `${hours} h ${String(mins).padStart(2, '0')} min restantes`;
  if (totalMin >= 1) return `${mins} min restantes`;
  return 'Moins d’une minute restante';
}

/** 0812… / 00243… / +243… → chiffres internationaux (243812…). */
function normalizePhone(raw: string): string {
  let digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = `243${digits.slice(1)}`;
  return digits;
}

function formatPhoneDisplay(intl: string): string {
  const d = intl.replace(/\D/g, '');
  if (d.startsWith('243') && d.length >= 9) {
    const rest = d.slice(3);
    return `+243 ${rest.slice(0, 3)} ${rest.slice(3, 6)} ${rest.slice(6)}`.trim();
  }
  return `+${d}`;
}

function isValidEmail(value: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value) && value.length <= 160;
}

/* ── Versets structurés ── */
interface VerseRow {
  id: string;
  book: string;
  book_number: number | null;
  chapter: string;
  verses: string;
  text: string;
  /** Clé de référence pour laquelle `text` a été chargé ('' = à charger). */
  textKey: string;
}

let rowCounter = 0;
function newRowId(): string {
  rowCounter += 1;
  return `v${Date.now().toString(36)}${rowCounter}`;
}

function emptyVerse(): VerseRow {
  return { id: newRowId(), book: '', book_number: null, chapter: '', verses: '', text: '', textKey: '' };
}

function bookOfRow(row: Pick<VerseRow, 'book_number' | 'book'>): BibleBookIndex | undefined {
  if (row.book_number) return BIBLE_INDEX.find((b) => b.n === row.book_number);
  return row.book ? findBook(row.book) : undefined;
}

/** « 16 », « 16-18 », « 16,18 » → liste de numéros de versets. */
function parseVerseSpec(spec: string): number[] | null {
  const parts = spec.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const out: number[] = [];
  for (const part of parts) {
    const m = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b < a || b - a > 100) return null;
    for (let i = a; i <= b; i += 1) {
      out.push(i);
      if (out.length > 120) return null;
    }
  }
  return out;
}

function verseRowError(row: VerseRow): string | null {
  const hasAny = Boolean(row.book || row.chapter.trim() || row.verses.trim());
  if (!hasAny) return null;
  if (!row.book) return 'Choisissez un livre.';
  const book = bookOfRow(row);
  if (!book) return 'Livre introuvable.';
  const ch = Number(row.chapter);
  if (!row.chapter.trim() || !Number.isInteger(ch) || ch < 1) return 'Indiquez un chapitre.';
  if (ch > book.chapters.length) return `Ce livre compte ${book.chapters.length} chapitres.`;
  if (!row.verses.trim()) return 'Indiquez le ou les versets (ex. 16 ou 16-18).';
  const nums = parseVerseSpec(row.verses);
  const maxV = book.chapters[ch - 1];
  if (!nums || nums.length === 0) return 'Format attendu : 16, 16-18 ou 16,18.';
  if (nums.some((n) => n < 1 || n > maxV)) return `Versets disponibles : 1 à ${maxV}.`;
  return null;
}

function refKeyOf(row: VerseRow): string {
  if (verseRowError(row) !== null) return '';
  return `${row.book_number ?? row.book}|${Number(row.chapter)}|${row.verses.trim()}`;
}

function verseLabel(row: Pick<VerseRow, 'book' | 'chapter' | 'verses'>): string {
  const ch = row.chapter.trim();
  const vs = row.verses.trim();
  return `${row.book} ${ch}${vs ? `:${vs}` : ''}`.trim();
}

function makeRow(data: Partial<VerseRow> = {}): VerseRow {
  const row: VerseRow = {
    id: newRowId(), book: '', book_number: null, chapter: '', verses: '', text: '', textKey: '',
    ...data,
  };
  row.id = newRowId();
  const key = refKeyOf(row);
  row.textKey = key && row.text ? key : '';
  return row;
}

async function loadVerseText(row: VerseRow): Promise<string> {
  const book = bookOfRow(row);
  if (!book) return '';
  const ch = Number(row.chapter);
  const nums = parseVerseSpec(row.verses) ?? [];
  const chapters = await fetchBook(book.n);
  const chapterData = chapters[ch - 1] || {};
  const parts: string[] = [];
  for (const n of nums) {
    const t = chapterData[String(n)];
    if (t) parts.push(`${n} ${t}`);
  }
  return parts.join(' ');
}

function versesFromForm(form: WorshipOratorForm | null): VerseRow[] {
  if (!form) return [emptyVerse()];
  const refs = Array.isArray(form.bible_references) ? form.bible_references : [];
  if (refs.length > 0) {
    return refs.slice(0, MAX_VERSES).map((r) => {
      const found = r.book_number ? BIBLE_INDEX.find((b) => b.n === r.book_number) : findBook(r.book || '');
      return makeRow({
        book: found?.name ?? r.book ?? '',
        book_number: found?.n ?? r.book_number ?? null,
        chapter: String(r.chapter ?? ''),
        verses: String(r.verses ?? ''),
        text: r.text || '',
      });
    });
  }
  if (form.bible_book) {
    const rows: VerseRow[] = [];
    const mk = (bookName: string, chapter: string, verses: string) => {
      const found = findBook(bookName);
      rows.push(makeRow({ book: found?.name ?? bookName, book_number: found?.n ?? null, chapter, verses }));
    };
    const pieces = (form.bible_verses || '').split(';').map((s) => s.trim()).filter(Boolean);
    let firstVerses = '';
    for (const piece of pieces) {
      const m = piece.match(/^(.+?)\s+(\d+)(?::([\d\-]+))?\s*$/);
      if (m && findBook(m[1].trim())) {
        mk(m[1].trim(), m[2], (m[3] || '').trim());
      } else if (!firstVerses) {
        firstVerses = piece;
      }
    }
    const first = makeRow({
      book: findBook(form.bible_book)?.name ?? form.bible_book,
      book_number: findBook(form.bible_book)?.n ?? null,
      chapter: form.bible_chapter || '',
      verses: firstVerses,
    });
    rows.unshift(first);
    return rows.slice(0, MAX_VERSES);
  }
  return [emptyVerse()];
}

/* ── Brouillon local ── */
interface OratorDraft {
  savedAt: number;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  title: string;
  church: string;
  theme: string;
  subTheme: string;
  messageType: OratorMessageType;
  language: OratorMessageLanguage;
  duration: string;
  verses: Array<{ book: string; book_number: number | null; chapter: string; verses: string; text: string }>;
  points: Array<{ title: string; description: string }>;
  summary: string;
  remarks: string;
}

function readDraft(token: string): OratorDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_PREFIX + token);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OratorDraft> | null;
    if (!parsed || typeof parsed.savedAt !== 'number' || !Array.isArray(parsed.verses)) return null;
    return parsed as OratorDraft;
  } catch {
    return null;
  }
}

/* ── Récapitulatif ── */
interface RecapData {
  oratorName: string;
  phone: string;
  email: string;
  title: string;
  church: string;
  theme: string;
  subTheme: string;
  messageType: OratorMessageType;
  language: OratorMessageLanguage;
  duration: string;
  verses: Array<{ label: string; text: string }>;
  points: Array<{ title: string; description: string }>;
  summary: string;
  remarks: string;
}

function RecapRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="py-2.5" style={{ borderTop: '1px solid rgba(255,255,255,.06)' }}>
      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] mb-1" style={{ color: '#A0AAC3' }}>{label}</p>
      <div className="text-sm leading-relaxed" style={{ color: 'rgba(247,243,238,.9)' }}>{children}</div>
    </div>
  );
}

function RecapContent({ data }: { data: RecapData }) {
  const chipStyle: CSSProperties = {
    background: 'rgba(212,168,67,.1)',
    border: '1px solid rgba(212,168,67,.2)',
    color: '#D4A843',
  };
  return (
    <div>
      <RecapRow label="Orateur">
        <span className="font-semibold">{data.oratorName || '—'}</span>
        {data.title ? <span style={{ color: 'rgba(247,243,238,.7)' }}> · {data.title}</span> : null}
        {data.church ? <span className="block text-xs" style={{ color: 'rgba(247,243,238,.65)' }}>{data.church}</span> : null}
      </RecapRow>
      <RecapRow label="Contact">
        <span>{data.phone ? formatPhoneDisplay(data.phone) : '—'}</span>
        {data.email ? <span className="block text-xs" style={{ color: 'rgba(247,243,238,.7)' }}>{data.email}</span> : null}
      </RecapRow>
      <RecapRow label="Message">
        <span className="font-semibold">{data.theme || '—'}</span>
        {data.subTheme ? <span className="block text-xs" style={{ color: 'rgba(247,243,238,.7)' }}>{data.subTheme}</span> : null}
        <div className="flex flex-wrap gap-1.5 mt-2">
          <span className="rounded-full px-2.5 py-0.5 text-[11px] font-medium" style={chipStyle}>{ORATOR_MESSAGE_TYPE_LABELS[data.messageType]}</span>
          <span className="rounded-full px-2.5 py-0.5 text-[11px] font-medium" style={chipStyle}>{ORATOR_LANGUAGE_LABELS[data.language]}</span>
          {data.duration ? (
            <span className="rounded-full px-2.5 py-0.5 text-[11px] font-medium" style={chipStyle}>{data.duration} minutes</span>
          ) : null}
        </div>
      </RecapRow>
      {data.verses.length > 0 && (
        <RecapRow label={`Versets bibliques (${data.verses.length})`}>
          <ul className="space-y-1.5">
            {data.verses.map((v, i) => (
              <li key={i}>
                <span className="font-semibold text-[13px]">{v.label}</span>
                {v.text ? (
                  <span className="block text-[13px] leading-relaxed" style={{ fontFamily: "'Playfair Display', serif", color: 'rgba(247,243,238,.78)' }}>
                    {v.text}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </RecapRow>
      )}
      {data.points.length > 0 && (
        <RecapRow label={`Grands points du message (${data.points.length})`}>
          <ol className="space-y-1.5">
            {data.points.map((p, i) => (
              <li key={i} className="text-[13px]">
                <span className="font-semibold">{i + 1}. {p.title}</span>
                {p.description ? <span className="block pl-4" style={{ color: 'rgba(247,243,238,.7)' }}>{p.description}</span> : null}
              </li>
            ))}
          </ol>
        </RecapRow>
      )}
      {data.summary ? (
        <RecapRow label="Résumé du message">
          <p className="whitespace-pre-wrap">{data.summary}</p>
        </RecapRow>
      ) : null}
      {data.remarks ? (
        <RecapRow label="Remarques">
          <p className="whitespace-pre-wrap">{data.remarks}</p>
        </RecapRow>
      ) : null}
    </div>
  );
}

function FieldError({ message }: { message?: string | null }) {
  if (!message) return null;
  return <p className="mt-1.5 text-[11px]" style={{ color: '#f87171' }}>{message}</p>;
}

function RecommendationsBlock({
  recommendations,
  ackMap,
  ackBusy,
  ackError,
  onAck,
}: {
  recommendations: WorshipFormRecommendation[];
  ackMap: Record<string, string>;
  ackBusy: string | null;
  ackError: string | null;
  onAck: (reco: WorshipFormRecommendation) => void;
}) {
  if (recommendations.length === 0) return null;
  return (
    <div className="fo-fade-up p-4 rounded-2xl mb-5" style={{ background: 'rgba(106,150,232,.06)', border: '1px solid rgba(106,150,232,.15)' }}>
      <div className="flex items-center gap-2 mb-1">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6A96E8" strokeWidth="2"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2V17h6v-.3c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z"/></svg>
        <span className="text-sm font-semibold" style={{ color: '#6A96E8' }}>Recommandations du département média</span>
      </div>
      <p className="text-xs mb-3 pl-6" style={{ color: '#A0AAC3' }}>Merci d'en prendre connaissance avant de finaliser votre message.</p>
      <ul className="space-y-2.5">
        {recommendations.map((r) => {
          const acked = ackMap[r.id];
          return (
            <li key={r.id} className="rounded-xl p-3.5" style={{ background: 'rgba(6,13,29,.45)', border: '1px solid rgba(255,255,255,.07)' }}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] mb-1" style={{ color: '#A0AAC3' }}>
                <span className="font-semibold" style={{ color: '#F7F3EE' }}>{r.author_name}</span>
                {r.author_role ? <span>· {r.author_role}</span> : null}
                <span>· {new Date(r.created_at).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })}</span>
              </div>
              <p className="text-sm whitespace-pre-wrap" style={{ color: 'rgba(247,243,238,.88)', lineHeight: 1.65 }}>{r.content}</p>
              <div className="mt-2.5 flex items-center gap-2">
                {acked ? (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium" style={{ color: '#25D366' }}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>
                    Pris connaissance le {new Date(acked).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onAck(r)}
                    disabled={ackBusy === r.id}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold fo-btn-press disabled:opacity-50"
                    style={{ background: 'rgba(106,150,232,.14)', border: '1px solid rgba(106,150,232,.3)', color: '#9DBBFF', cursor: 'pointer', fontFamily: 'inherit' }}
                  >
                    {ackBusy === r.id ? (
                      <span className="inline-block w-3 h-3 border-2 border-transparent border-t-current rounded-full animate-spin" />
                    ) : (
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>
                    )}
                    J'ai pris connaissance
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {ackError ? <p className="mt-2 text-[11px]" style={{ color: '#f87171' }}>{ackError}</p> : null}
    </div>
  );
}

export function FormOrateurBrandedPage({ token }: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loadTimedOut, setLoadTimedOut] = useState(false);

  const [link, setLink] = useState<WorshipFormLink | null>(null);
  const [service, setService] = useState<WorshipService | null>(null);
  const [serviceNotes, setServiceNotes] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const [closedReason, setClosedReason] = useState<'lien_expire' | 'date_limite' | null>(null);
  const [existingForm, setExistingForm] = useState<WorshipOratorForm | null>(null);
  const [serverPoints, setServerPoints] = useState<WorshipOratorPoint[]>([]);
  const [recommendations, setRecommendations] = useState<WorshipFormRecommendation[]>([]);
  const [ackMap, setAckMap] = useState<Record<string, string>>({});
  const [ackBusy, setAckBusy] = useState<string | null>(null);
  const [ackError, setAckError] = useState<string | null>(null);

  // Champs du formulaire
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [title, setTitle] = useState('');
  const [church, setChurch] = useState('');
  const [theme, setTheme] = useState('');
  const [subTheme, setSubTheme] = useState('');
  const [messageType, setMessageType] = useState<OratorMessageType>('predication');
  const [language, setLanguage] = useState<OratorMessageLanguage>('francais');
  const [duration, setDuration] = useState('');
  const [verses, setVerses] = useState<VerseRow[]>([emptyVerse()]);
  const [points, setPoints] = useState<{ title: string; description: string }[]>([{ title: '', description: '' }]);
  const [summary, setSummary] = useState('');
  const [remarks, setRemarks] = useState('');

  // UX
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const [showRecap, setShowRecap] = useState(false);
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const touch = (key: string) => setTouched((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  const showErr = (key: string) => Boolean(touched[key] || submitAttempted);

  /* ── Chargement initial ── */
  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Lien + culte + formulaire existant via RPC sécurisée (repli direct
      // tant que la migration 20261214000000 n'est pas appliquée).
      const bundle = await loadWorshipForm(token);
      if (!bundle) {
        setError('Lien invalide ou introuvable.');
        setLoading(false);
        return;
      }

      const linkData = bundle.link;

      /* Un jeton « président de culte » relève du formulaire complet de
         planification (grille du culte) : on bascule sur #/form-culte/… au
         lieu de l'enregistrer par erreur comme formulaire orateur. */
      if (linkData.link_type === 'president') {
        window.location.hash = '#/form-culte/' + encodeURIComponent(token);
        return;
      }

      if (linkData.expires_at && new Date(linkData.expires_at) < new Date()) {
        setError('Ce lien a expiré. Contactez le département média.');
        setLoading(false);
        return;
      }

      setLink(linkData);

      const svcData = bundle.service;
      const safeSvc = {
        ...svcData,
        date: String(svcData.date ?? ''),
        time: String(svcData.time ?? ''),
        type: String(svcData.type ?? ''),
        orator_name: svcData.orator_name ? String(svcData.orator_name) : null,
        president_name: svcData.president_name ? String(svcData.president_name) : null,
        status: String(svcData.status ?? ''),
        notes: svcData.notes ? String(svcData.notes) : null,
      };
      setService(safeSvc as WorshipService);
      setServiceNotes(safeSvc.notes);
      setClosed(bundle.closed);
      setClosedReason(bundle.closedReason);

      const formData = bundle.existingForm;
      setExistingForm(formData);
      setServerPoints(bundle.points);

      const recos = bundle.recommendations || [];
      setRecommendations(recos);
      const acks: Record<string, string> = {};
      recos.forEach((r) => { if (r.acknowledged_at) acks[r.id] = r.acknowledged_at; });
      setAckMap(acks);

      // Préremplissage depuis la fiche serveur (ou le nom prévu au planning).
      const applyServer = (form: WorshipOratorForm | null) => {
        setTouched({});
        setSubmitAttempted(false);
        if (form) {
          const full = String(form.orator_name || '').trim();
          const parts = full.split(/\s+/).filter(Boolean);
          if (parts.length > 1) {
            setFirstName(parts[0]);
            setLastName(parts.slice(1).join(' '));
          } else {
            setFirstName('');
            setLastName(parts[0] || '');
          }
          setPhone(form.orator_phone ? formatPhoneDisplay(form.orator_phone) : '');
          setEmail(form.orator_email || '');
          setTitle(form.orator_title || '');
          setChurch(form.orator_church || '');
          setTheme(form.theme || '');
          setSubTheme(form.sub_theme || '');
          setMessageType((form.message_type as OratorMessageType) || 'predication');
          setLanguage((form.message_language as OratorMessageLanguage) || 'francais');
          setDuration(form.duration_minutes != null ? String(form.duration_minutes) : '');
          setVerses(versesFromForm(form));
          setSummary(form.summary || '');
          setRemarks(form.remarks || '');
        } else {
          const prefill = String(svcData.orator_name || '').trim();
          const parts = prefill.split(/\s+/).filter(Boolean);
          if (parts.length > 1) {
            setFirstName(parts[0]);
            setLastName(parts.slice(1).join(' '));
          } else {
            setFirstName('');
            setLastName(parts[0] || '');
          }
          setPhone('');
          setEmail('');
          setTitle('');
          setChurch('');
          setTheme('');
          setSubTheme('');
          setMessageType('predication');
          setLanguage('francais');
          setDuration('');
          setVerses([emptyVerse()]);
          setSummary('');
          setRemarks('');
        }
      };
      applyServer(formData);

      // Brouillon local : restauré s'il est plus récent que la fiche serveur.
      const draft = readDraft(token);
      if (draft && !bundle.closed) {
        const formUpdated = formData?.updated_at ? Date.parse(formData.updated_at) : 0;
        if (!formData || draft.savedAt > formUpdated) {
          setFirstName(draft.firstName || '');
          setLastName(draft.lastName || '');
          setPhone(draft.phone || '');
          setEmail(draft.email || '');
          setTitle(draft.title || '');
          setChurch(draft.church || '');
          setTheme(draft.theme || '');
          setSubTheme(draft.subTheme || '');
          setMessageType(draft.messageType === 'enseignement' || draft.messageType === 'temoignage' ? draft.messageType : 'predication');
          setLanguage(draft.language === 'lingala' || draft.language === 'swahili' ? draft.language : 'francais');
          setDuration(draft.duration || '');
          setVerses(
            draft.verses.length > 0
              ? draft.verses.slice(0, MAX_VERSES).map((v) => makeRow({
                book: v.book || '',
                book_number: v.book_number ?? null,
                chapter: v.chapter || '',
                verses: v.verses || '',
                text: v.text || '',
              }))
              : [emptyVerse()],
          );
          if (Array.isArray(draft.points) && draft.points.length > 0) {
            setPoints(draft.points.slice(0, MAX_POINTS).map((p) => ({ title: p.title || '', description: p.description || '' })));
          }
          setSummary(draft.summary || '');
          setRemarks(draft.remarks || '');
          setSavedAt(draft.savedAt);
          setDraftRestored(true);
        }
      }
    } catch (err: unknown) {
      setError(err instanceof Error && err.message ? err.message : 'Une erreur est survenue.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  /* ── Délai de chargement ── */
  useEffect(() => {
    const timer = setTimeout(() => { if (loading) setLoadTimedOut(true); }, 12000);
    return () => clearTimeout(timer);
  }, [loading]);

  useEffect(() => { loadData(); }, [loadData]);

  /* ── Date limite effective (lien ou culte, la plus proche) ── */
  const deadlineInfo = useMemo(() => {
    const items: Array<{ ts: number; iso: string }> = [];
    if (link?.expires_at) {
      const ts = Date.parse(link.expires_at);
      if (!Number.isNaN(ts)) items.push({ ts, iso: link.expires_at });
    }
    if (service?.form_deadline_at) {
      const ts = Date.parse(service.form_deadline_at);
      if (!Number.isNaN(ts)) items.push({ ts, iso: service.form_deadline_at });
    }
    items.sort((a, b) => a.ts - b.ts);
    return items[0] ?? null;
  }, [link, service]);

  const liveClosed = closed || (deadlineInfo !== null && now >= deadlineInfo.ts);

  /* ── Aperçu du texte biblique (Louis Segond 1910) ── */
  const refKeys = verses.map((v) => refKeyOf(v)).join('|');
  useEffect(() => {
    if (!link) return;
    let cancelled = false;
    verses.forEach((row) => {
      const key = refKeyOf(row);
      if (!key || row.textKey === key) return;
      loadVerseText(row)
        .then((text) => {
          if (cancelled) return;
          setVerses((prev) => prev.map((p) => (p.id === row.id && refKeyOf(p) === key ? { ...p, text, textKey: key } : p)));
        })
        .catch(() => {
          if (cancelled) return;
          setVerses((prev) => prev.map((p) => (p.id === row.id && refKeyOf(p) === key ? { ...p, text: '', textKey: key } : p)));
        });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refKeys, link]);

  /* ── Brouillon automatique ── */
  const hasContent = useMemo(() => Boolean(
    firstName.trim() || lastName.trim() || phone.trim() || email.trim() || title.trim() || church.trim()
    || theme.trim() || subTheme.trim() || duration.trim() || summary.trim() || remarks.trim()
    || verses.some((v) => v.book || v.chapter.trim() || v.verses.trim())
    || points.some((p) => p.title.trim() || p.description.trim()),
  ), [firstName, lastName, phone, email, title, church, theme, subTheme, duration, summary, remarks, verses, points]);

  useEffect(() => {
    if (!link || loading || liveClosed || success) return;
    if (!hasContent) return;
    const timer = setTimeout(() => {
      const ts = Date.now();
      const draft: OratorDraft = {
        savedAt: ts,
        firstName, lastName, phone, email, title, church, theme, subTheme,
        messageType, language, duration,
        verses: verses.map(({ book, book_number, chapter, verses: vs, text }) => ({ book, book_number, chapter, verses: vs, text })),
        points, summary, remarks,
      };
      try {
        localStorage.setItem(DRAFT_PREFIX + token, JSON.stringify(draft));
        setSavedAt(ts);
      } catch {
        /* stockage local indisponible (navigation privée) */
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [link, loading, liveClosed, success, hasContent, token, firstName, lastName, phone, email, title, church, theme, subTheme, messageType, language, duration, verses, points, summary, remarks]);

  /* ── Validation ── */
  const errors = useMemo(() => {
    const map: Record<string, string> = {};
    if (!firstName.trim()) map.firstName = 'Le prénom est obligatoire.';
    if (!lastName.trim()) map.lastName = 'Le nom de famille est obligatoire.';
    const p = normalizePhone(phone);
    if (!phone.trim()) map.phone = 'Le numéro de téléphone / WhatsApp est obligatoire.';
    else if (p.length < 9 || p.length > 15) map.phone = 'Numéro invalide. Exemple : 0812 345 678 ou +243 812 345 678.';
    if (email.trim() && !isValidEmail(email.trim())) map.email = 'Adresse e-mail invalide.';
    if (theme.trim().length < 2) map.theme = 'Le thème principal est obligatoire.';
    if (duration.trim() !== '') {
      const d = Number(duration);
      if (!Number.isInteger(d) || d < 5 || d > 240) map.duration = 'Indiquez une durée en minutes entre 5 et 240.';
    }
    verses.forEach((row) => {
      const e = verseRowError(row);
      if (e) map[`verse-${row.id}`] = e;
    });
    points.forEach((pt, idx) => {
      if (pt.description.trim() && !pt.title.trim()) map[`point-${idx}`] = 'Indiquez un titre pour ce point.';
    });
    return map;
  }, [firstName, lastName, phone, email, theme, duration, verses, points]);

  const progress = useMemo(() => {
    const checks = [
      firstName.trim().length > 0,
      lastName.trim().length > 0,
      normalizePhone(phone).length >= 9,
      theme.trim().length > 0,
      verses.some((v) => v.book && v.chapter && v.verses && !verseRowError(v)),
      Boolean(messageType),
      Boolean(language),
      points.some((p) => p.title.trim()),
      summary.trim().length > 0,
      duration.trim().length > 0,
    ];
    return Math.round((checks.filter(Boolean).length / checks.length) * 100);
  }, [firstName, lastName, phone, theme, verses, messageType, language, points, summary, duration]);

  const recap = useMemo<RecapData>(() => ({
    oratorName: `${firstName.trim()} ${lastName.trim()}`.trim(),
    phone: normalizePhone(phone),
    email: email.trim(),
    title: title.trim(),
    church: church.trim(),
    theme: theme.trim(),
    subTheme: subTheme.trim(),
    messageType,
    language,
    duration: duration.trim(),
    verses: verses
      .filter((v) => v.book || v.chapter.trim() || v.verses.trim())
      .map((v) => {
        const key = refKeyOf(v);
        return { label: verseLabel(v), text: key && v.textKey === key ? v.text : '' };
      }),
    points: points
      .filter((p) => p.title.trim() || p.description.trim())
      .map((p) => ({ title: p.title.trim(), description: p.description.trim() })),
    summary: summary.trim(),
    remarks: remarks.trim(),
  }), [firstName, lastName, phone, email, title, church, theme, subTheme, messageType, language, duration, verses, points, summary, remarks]);

  /* ── Gestion des versets ── */
  const addVerse = () => {
    if (verses.length >= MAX_VERSES) return;
    setVerses((prev) => [...prev, emptyVerse()]);
  };
  const removeVerse = (id: string) => {
    setVerses((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.id !== id)));
  };
  const updateVerse = (id: string, patch: Partial<Pick<VerseRow, 'book' | 'book_number' | 'chapter' | 'verses'>>) => {
    setVerses((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  /* ── Gestion des points ── */
  const addPoint = () => {
    if (points.length >= MAX_POINTS) return;
    setPoints((prev) => [...prev, { title: '', description: '' }]);
  };
  const removePoint = (idx: number) => {
    if (points.length <= 1) return;
    setPoints((prev) => prev.filter((_, i) => i !== idx));
  };
  const updatePoint = (idx: number, field: 'title' | 'description', value: string) => {
    setPoints((prev) => prev.map((p, i) => (i === idx ? { ...p, [field]: value } : p)));
  };

  /* ── Brouillon : ignorer et revenir à la fiche serveur ── */
  const discardDraft = () => {
    try { localStorage.removeItem(DRAFT_PREFIX + token); } catch { /* rien */ }
    setDraftRestored(false);
    setSavedAt(null);
    setTouched({});
    setSubmitAttempted(false);
    setError(null);
    if (existingForm) {
      const full = String(existingForm.orator_name || '').trim();
      const parts = full.split(/\s+/).filter(Boolean);
      if (parts.length > 1) {
        setFirstName(parts[0]);
        setLastName(parts.slice(1).join(' '));
      } else {
        setFirstName('');
        setLastName(parts[0] || '');
      }
      setPhone(existingForm.orator_phone ? formatPhoneDisplay(existingForm.orator_phone) : '');
      setEmail(existingForm.orator_email || '');
      setTitle(existingForm.orator_title || '');
      setChurch(existingForm.orator_church || '');
      setTheme(existingForm.theme || '');
      setSubTheme(existingForm.sub_theme || '');
      setMessageType((existingForm.message_type as OratorMessageType) || 'predication');
      setLanguage((existingForm.message_language as OratorMessageLanguage) || 'francais');
      setDuration(existingForm.duration_minutes != null ? String(existingForm.duration_minutes) : '');
      setVerses(versesFromForm(existingForm));
      setPoints(serverPoints.length > 0
        ? serverPoints.slice(0, MAX_POINTS).map((p) => ({ title: p.title || '', description: p.description || '' }))
        : [{ title: '', description: '' }]);
      setSummary(existingForm.summary || '');
      setRemarks(existingForm.remarks || '');
    } else {
      setPhone('');
      setEmail('');
      setTitle('');
      setChurch('');
      setTheme('');
      setSubTheme('');
      setMessageType('predication');
      setLanguage('francais');
      setDuration('');
      setVerses([emptyVerse()]);
      setPoints([{ title: '', description: '' }]);
      setSummary('');
      setRemarks('');
    }
  };

  /* ── Accusé de réception d'une recommandation ── */
  const handleAck = async (reco: WorshipFormRecommendation) => {
    if (ackMap[reco.id] || ackBusy) return;
    setAckBusy(reco.id);
    setAckError(null);
    setAckMap((prev) => ({ ...prev, [reco.id]: new Date().toISOString() }));
    try {
      const ts = await acknowledgeOratorRecommendation(token, reco.id);
      if (ts) setAckMap((prev) => ({ ...prev, [reco.id]: ts }));
    } catch (e: unknown) {
      setAckMap((prev) => {
        const next = { ...prev };
        delete next[reco.id];
        return next;
      });
      setAckError(e instanceof Error && e.message ? e.message : "Impossible d'enregistrer la prise de connaissance.");
    } finally {
      setAckBusy(null);
    }
  };

  /* ── Ouverture du récapitulatif ── */
  const handleOpenRecap = () => {
    setSubmitAttempted(true);
    setError(null);
    const msgs = Object.values(errors);
    if (msgs.length > 0) {
      setError(`Formulaire incomplet : ${msgs[0]}${msgs.length > 1 ? ` (et ${msgs.length - 1} autre${msgs.length > 2 ? 's' : ''} champ${msgs.length > 2 ? 's' : ''} à corriger)` : ''}`);
      return;
    }
    setShowRecap(true);
  };

  /* ── Envoi ── */
  const handleSubmit = async () => {
    setSubmitAttempted(true);
    const msgs = Object.values(errors);
    if (msgs.length > 0) {
      setShowRecap(false);
      setError(`Formulaire incomplet : ${msgs[0]}`);
      return;
    }

    const oratorName = `${firstName.trim()} ${lastName.trim()}`.trim();
    const filledVerses = verses.filter((v) => v.book && v.chapter.trim() && v.verses.trim() && !verseRowError(v));
    const first = filledVerses[0];
    const extraRefs = filledVerses.slice(1).map((v) => `${verseLabel(v)}`);

    // Compatibilité avec les anciennes colonnes (première référence + suite).
    const bible_book = first ? first.book : null;
    const bible_chapter = first ? first.chapter.trim() : null;
    const bible_verses = first
      ? [first.verses.trim(), ...extraRefs].filter(Boolean).join('; ') || null
      : null;

    const bibleReferences: OratorBibleReference[] = filledVerses.map((v) => {
      const key = refKeyOf(v);
      return {
        book: v.book,
        book_number: v.book_number,
        chapter: v.chapter.trim(),
        verses: v.verses.trim(),
        text: key && v.textKey === key ? v.text : '',
      };
    });

    const cleanPoints = points
      .filter((p) => p.title.trim())
      .slice(0, MAX_POINTS)
      .map((p) => ({ title: p.title.trim(), description: p.description.trim() || null }));
    const dur = duration.trim() !== '' ? Number(duration) : null;

    setSubmitting(true);
    setError(null);
    try {
      const res = await submitWorshipOratorForm(token, {
        oratorName,
        theme: theme.trim(),
        subTheme: subTheme.trim() || null,
        bibleBook: bible_book,
        bibleChapter: bible_chapter,
        bibleVerses: bible_verses,
        summary: summary.trim() || null,
        remarks: remarks.trim() || null,
        points: cleanPoints,
        oratorPhone: normalizePhone(phone),
        oratorEmail: email.trim() || null,
        oratorTitle: title.trim() || null,
        oratorChurch: church.trim() || null,
        messageLanguage: language,
        messageType,
        durationMinutes: dur,
        bibleReferences,
      });

      setExistingForm(res.form);
      setServerPoints(res.points);
      try { localStorage.removeItem(DRAFT_PREFIX + token); } catch { /* rien */ }
      setSavedAt(null);
      setDraftRestored(false);
      setShowRecap(false);
      setSuccess(true);
      setNow(Date.now());
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: unknown) {
      const msg = err instanceof Error && err.message
        ? err.message
        : "Erreur lors de l'envoi. Utilisez le bouton WhatsApp comme alternative.";
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  /* ── Repli WhatsApp ── */
  const sendViaWhatsApp = () => {
    const oratorName = `${firstName.trim()} ${lastName.trim()}`.trim();
    if (!oratorName || !theme.trim()) {
      setSubmitAttempted(true);
      setError('Remplissez au moins le nom et le thème.');
      return;
    }
    const dateStr = service ? formatDateFr(service.date) : '';
    const timeStr = service?.time || '';

    let msg = `*FORMULAIRE ORATEUR*\n`;
    msg += `Culte: ${dateStr} ${timeStr}\n`;
    msg += `Type: ${service?.type || ''}\n\n`;
    msg += `*Orateur:* ${oratorName}\n`;
    if (title.trim()) msg += `*Fonction:* ${title.trim()}\n`;
    if (church.trim()) msg += `*Assemblée:* ${church.trim()}\n`;
    if (normalizePhone(phone)) msg += `*Téléphone / WhatsApp:* ${formatPhoneDisplay(normalizePhone(phone))}\n`;
    if (email.trim()) msg += `*E-mail:* ${email.trim()}\n`;
    msg += `*Thème:* ${theme.trim()}\n`;
    if (subTheme.trim()) msg += `*Sous-thème:* ${subTheme.trim()}\n`;
    msg += `*Type de message:* ${ORATOR_MESSAGE_TYPE_LABELS[messageType]} · *Langue:* ${ORATOR_LANGUAGE_LABELS[language]}`;
    if (duration.trim()) msg += ` · *Durée:* ${duration.trim()} min`;
    msg += `\n`;

    const filledVerses = verses.filter((v) => v.book && v.chapter.trim());
    if (filledVerses.length > 0) {
      msg += `\n*Versets bibliques:*\n`;
      filledVerses.forEach((v, i) => {
        msg += `${i + 1}. ${verseLabel(v)}`;
        const key = refKeyOf(v);
        if (key && v.textKey === key && v.text) msg += ` — « ${v.text} »`;
        msg += '\n';
      });
    }

    const filledPoints = points.filter((p) => p.title.trim());
    if (filledPoints.length > 0) {
      msg += `\n*Grands points du message:*\n`;
      filledPoints.forEach((p, i) => {
        msg += `${i + 1}. ${p.title}`;
        if (p.description) msg += ` — ${p.description}`;
        msg += '\n';
      });
    }

    if (summary.trim()) msg += `\n*Résumé:*\n${summary.trim()}\n`;
    if (remarks.trim()) msg += `\n*Remarques:* ${remarks.trim()}\n`;

    openWhatsApp(null, msg);
  };

  /* ═══════════════════════════════════════════════════════════════
     LOADING
     ═══════════════════════════════════════════════════════════════ */
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: '#060D1D' }}>
        <div className="text-center fo-fade-in">
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-5 fo-float" style={{ background: 'linear-gradient(135deg, rgba(212,168,67,.15), rgba(212,168,67,.05))', border: '1px solid rgba(212,168,67,.2)' }}>
            <img src={LOGO_URL} alt="" style={{ width: 36, height: 36, objectFit: 'contain' }} />
          </div>
          <p className="text-sm font-medium" style={{ color: '#A0AAC3' }}>Chargement du formulaire…</p>
          {loadTimedOut && (
            <div className="mt-4 fo-fade-up">
              <p className="text-xs mb-3" style={{ color: 'rgba(247,243,238,0.5)' }}>Le chargement est lent. Vérifiez votre connexion.</p>
              <button
                onClick={() => { setLoadTimedOut(false); loadData(); }}
                className="px-4 py-2 rounded-xl text-xs font-semibold fo-btn-press"
                style={{ background: 'rgba(212,168,67,.15)', border: '1px solid rgba(212,168,67,.3)', color: '#D4A843', cursor: 'pointer' }}
              >
                Réessayer
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ═══════════════════════════════════════════════════════════════
     ERROR (lien invalide, expiré sans réponse, etc.)
     ═══════════════════════════════════════════════════════════════ */
  if (error && !link) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4" style={{ background: '#060D1D' }}>
        <div className="text-center max-w-md fo-scale-in">
          <div className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4" style={{ background: 'rgba(227,34,31,.1)' }}>
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2"><circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" /></svg>
          </div>
          <h2 className="text-xl font-bold mb-2" style={{ color: '#F7F3EE', fontFamily: "'Playfair Display', serif" }}>Erreur</h2>
          <p className="text-sm" style={{ color: '#A0AAC3' }}>{error}</p>
        </div>
      </div>
    );
  }

  if (!link || !service) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4" style={{ background: '#060D1D' }}>
        <p className="text-sm" style={{ color: '#A0AAC3' }}>Formulaire indisponible.</p>
      </div>
    );
  }

  const dateStr = formatDateFr(service.date);
  const timeStr = (service.time || '').slice(0, 5);
  const serviceTypeLabel = SERVICE_TYPE_LABELS[service.type] ?? '';
  const phoneIntl = normalizePhone(phone);
  const deadlineLabel = deadlineInfo ? formatDateTimeFr(deadlineInfo.iso) : '';
  const countdownLabel = liveClosed
    ? 'Date limite dépassée'
    : deadlineInfo
      ? `Temps restant : ${formatRemaining(deadlineInfo.ts - now)}`
      : 'À envoyer au moins une heure avant le culte';
  const refCode = existingForm?.id
    ? `REF-${existingForm.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase()}`
    : null;
  const logoBlock = (
    <div className="relative fo-float mx-auto" style={{ width: 72, height: 72 }}>
      <div
        className="rounded-2xl flex items-center justify-center w-full h-full"
        style={{
          background: 'linear-gradient(145deg, rgba(212,168,67,.18), rgba(212,168,67,.06))',
          border: '2px solid rgba(212,168,67,.3)',
        }}
      >
        <img src={LOGO_URL} alt={CHURCH_NAME} style={{ width: 46, height: 46, objectFit: 'contain' }} />
      </div>
    </div>
  );
  const brandFooter = (
    <div className="text-center pt-8 mt-6 fo-fade-in" style={{ borderTop: '1px solid rgba(255,255,255,.06)' }}>
      <div className="flex items-center justify-center gap-2 mb-2">
        <div style={{ width: 24, height: 1, background: 'rgba(212,168,67,.3)' }} />
        <img src={LOGO_URL} alt="" style={{ width: 20, height: 20, objectFit: 'contain', opacity: .5 }} />
        <div style={{ width: 24, height: 1, background: 'rgba(212,168,67,.3)' }} />
      </div>
      <p className="text-xs font-semibold" style={{ color: '#D4A843' }}>Département de Média et Communication</p>
      <p className="text-xs mt-1" style={{ color: 'rgba(160,170,195,.5)' }}>&copy; {new Date().getFullYear()} {CHURCH_NAME} — Tous droits réservés</p>
    </div>
  );

  /* ═══════════════════════════════════════════════════════════════
     SUCCESS — réponse enregistrée, modification possible avant échéance
     ═══════════════════════════════════════════════════════════════ */
  if (success) {
    return (
      <div className="min-h-screen" style={{ background: '#060D1D', color: '#F7F3EE', fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}>
        <div className="max-w-2xl mx-auto px-4 py-10">
          <div className="text-center fo-fade-up mb-6">
            {logoBlock}
            <p className="mt-4 text-xs font-semibold uppercase tracking-[0.18em]" style={{ color: '#D4A843' }}>{CHURCH_NAME}</p>
          </div>

          <div className="fo-scale-in rounded-3xl p-6 sm:p-8" style={{ background: 'linear-gradient(145deg, #0F2147, #132a54)', border: '1px solid rgba(37,211,102,.22)' }}>
            <div className="text-center">
              <div className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4" style={{ background: 'rgba(37,211,102,.1)' }}>
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#25D366" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>
              </div>
              <h2 className="text-2xl font-bold mb-2" style={{ fontFamily: "'Playfair Display', serif", color: '#F7F3EE' }}>
                {liveClosed ? 'Réponse enregistrée' : 'Formulaire envoyé !'}
              </h2>
              <p className="text-sm max-w-md mx-auto" style={{ color: '#A0AAC3', lineHeight: 1.7 }}>
                Merci{firstName.trim() ? ` ${firstName.trim()}` : ''}. Votre formulaire a bien été transmis au département de média de la {CHURCH_NAME}.
              </p>
              {refCode ? (
                <p className="mt-3 inline-block rounded-lg px-3 py-1.5 font-mono text-[11px]" style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.1)', color: '#D4A843' }}>
                  Référence : {refCode}
                </p>
              ) : null}
            </div>

            <div className="mt-6 rounded-2xl px-4 py-1" style={{ background: 'rgba(6,13,29,.45)', border: '1px solid rgba(255,255,255,.07)' }}>
              <RecapContent data={recap} />
            </div>

            {liveClosed ? (
              <div className="mt-5 flex items-start gap-2.5 rounded-xl p-3.5" style={{ background: 'rgba(212,168,67,.07)', border: '1px solid rgba(212,168,67,.18)' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#D4A843" strokeWidth="2" className="shrink-0 mt-0.5"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                <p className="text-xs leading-relaxed" style={{ color: 'rgba(247,243,238,.78)' }}>
                  La date limite est dépassée : votre réponse est désormais verrouillée. Contactez le département média si une correction est nécessaire.
                </p>
              </div>
            ) : (
              <p className="mt-5 text-center text-xs" style={{ color: 'rgba(160,170,195,.75)' }}>
                Vous pouvez encore modifier votre réponse{deadlineLabel ? ` jusqu'au ${deadlineLabel}` : ' avant la date limite'}. Passé ce délai, elle sera verrouillée.
              </p>
            )}

            <div className="mt-5 flex flex-col sm:flex-row gap-3">
              {!liveClosed && (
                <button
                  type="button"
                  onClick={() => { setSuccess(false); setError(null); setNow(Date.now()); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  className="flex-1 px-6 py-3 rounded-2xl text-sm font-semibold fo-btn-press"
                  style={{ background: 'rgba(212,168,67,.14)', border: '1px solid rgba(212,168,67,.3)', color: '#D4A843', cursor: 'pointer', fontFamily: 'inherit' }}
                >
                  Modifier ma réponse
                </button>
              )}
              <button
                type="button"
                onClick={() => { window.location.href = window.location.origin + '/'; }}
                className="flex-1 px-6 py-3 rounded-2xl text-sm font-semibold fo-btn-press"
                style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.12)', color: '#F7F3EE', cursor: 'pointer', fontFamily: 'inherit' }}
              >
                Retour à l'accueil
              </button>
            </div>
          </div>

          {brandFooter}
        </div>
      </div>
    );
  }

  /* ═══════════════════════════════════════════════════════════════
     FORM RENDER
     ═══════════════════════════════════════════════════════════════ */
  return (
    <div className="min-h-screen" style={{ background: '#060D1D', color: '#F7F3EE', fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}>

      {/* ═══════════════════════════════════════════════════════════
          HERO BRANDING SECTION — Purely visual, NOT submitted with data
          ═══════════════════════════════════════════════════════════ */}
      <div className="relative overflow-hidden" style={{ minHeight: 320 }}>
        <div className="absolute inset-0 fo-fade-in">
          <img
            src={CHURCH_PHOTO}
            alt=""
            className="w-full h-full object-cover"
            style={{ filter: 'brightness(.35) saturate(1.2)' }}
          />
          <div className="absolute inset-0" style={{
            background: 'linear-gradient(180deg, rgba(6,13,29,.3) 0%, rgba(6,13,29,.6) 50%, #060D1D 100%)',
          }} />
          <div className="absolute inset-0" style={{
            background: 'repeating-linear-gradient(90deg, transparent, transparent 80px, rgba(212,168,67,.03) 80px, rgba(212,168,67,.03) 81px)',
          }} />
        </div>

        <div className="relative z-10 flex flex-col items-center justify-center text-center px-4" style={{ paddingTop: 60, paddingBottom: 50 }}>
          <div className="fo-fade-up fo-stagger-1" style={{ marginBottom: 20 }}>
            <div className="relative fo-float">
              <div
                className="rounded-2xl flex items-center justify-center"
                style={{
                  width: 88,
                  height: 88,
                  background: 'linear-gradient(145deg, rgba(212,168,67,.18), rgba(212,168,67,.06))',
                  border: '2px solid rgba(212,168,67,.3)',
                  animation: 'fo-pulseGlow 3s ease-in-out infinite',
                  backdropFilter: 'blur(12px)',
                }}
              >
                <img src={LOGO_URL} alt={CHURCH_NAME} style={{ width: 58, height: 58, objectFit: 'contain' }} />
              </div>
              <div className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full" style={{ background: '#D4A843', opacity: .6 }} />
              <div className="absolute -bottom-1 -left-1 w-2 h-2 rounded-full" style={{ background: '#6A96E8', opacity: .5 }} />
            </div>
          </div>

          <h1
            className="fo-fade-up fo-stagger-2"
            style={{
              fontFamily: "'Playfair Display', serif",
              fontSize: 'clamp(1.4rem, 4vw, 2rem)',
              fontWeight: 700,
              color: '#F7F3EE',
              letterSpacing: '-.01em',
              lineHeight: 1.2,
              marginBottom: 8,
              textShadow: '0 2px 20px rgba(0,0,0,.4)',
            }}
          >
            {CHURCH_NAME}
          </h1>

          <div className="fo-fade-up fo-stagger-3 flex items-center gap-3" style={{ marginBottom: 12 }}>
            <div style={{ width: 32, height: 1, background: 'linear-gradient(90deg, transparent, rgba(212,168,67,.5))' }} />
            <svg width="12" height="12" viewBox="0 0 24 24" fill="#D4A843" style={{ opacity: .7 }}><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" /></svg>
            <div style={{ width: 32, height: 1, background: 'linear-gradient(90deg, rgba(212,168,67,.5), transparent)' }} />
          </div>

          <p
            className="fo-fade-up fo-stagger-3"
            style={{
              fontSize: '.85rem',
              fontWeight: 600,
              color: '#D4A843',
              letterSpacing: '.06em',
              textTransform: 'uppercase',
              marginBottom: 16,
              textShadow: '0 1px 10px rgba(0,0,0,.3)',
            }}
          >
            Formulaire de l'Orateur
          </p>

          {dateStr && (
            <div
              className="fo-fade-up fo-stagger-4 flex flex-wrap items-center justify-center gap-2 px-4 py-2 rounded-full"
              style={{
                background: 'rgba(255,255,255,.06)',
                border: '1px solid rgba(255,255,255,.1)',
                backdropFilter: 'blur(10px)',
              }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#D4A843" strokeWidth="2"><rect width="18" height="18" x="3" y="4" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
              <span style={{ fontSize: '.8rem', fontWeight: 500, color: 'rgba(247,243,238,.85)' }}>{dateStr}</span>
              {timeStr && (
                <>
                  <span style={{ color: 'rgba(255,255,255,.2)' }}>&middot;</span>
                  <span style={{ fontSize: '.8rem', fontWeight: 500, color: 'rgba(247,243,238,.85)' }}>{timeStr}</span>
                </>
              )}
              {serviceTypeLabel && (
                <>
                  <span style={{ color: 'rgba(255,255,255,.2)' }}>&middot;</span>
                  <span style={{ fontSize: '.75rem', color: '#6A96E8', fontWeight: 500 }}>{serviceTypeLabel}</span>
                </>
              )}
            </div>
          )}
        </div>

        <div className="absolute bottom-0 left-0 right-0 h-16" style={{
          background: 'linear-gradient(180deg, transparent, #060D1D)',
        }} />
      </div>

      {/* ═══════════════════════════════════════════════════════════
          CONTENU
          ═══════════════════════════════════════════════════════════ */}
      <div className="max-w-2xl mx-auto px-4" style={{ paddingBottom: liveClosed ? 48 : 130, marginTop: -8 }}>

        {serviceNotes && (
          <div
            className="fo-fade-up fo-stagger-3 p-4 rounded-2xl mb-5"
            style={{ background: 'rgba(106,150,232,.06)', border: '1px solid rgba(106,150,232,.12)' }}
          >
            <div className="flex items-center gap-2 mb-2">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6A96E8" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
              <span className="text-sm font-semibold" style={{ color: '#6A96E8' }}>Message du département</span>
            </div>
            <p className="text-sm pl-6" style={{ color: 'rgba(247,243,238,.8)', lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>{serviceNotes}</p>
          </div>
        )}

        <RecommendationsBlock
          recommendations={recommendations}
          ackMap={ackMap}
          ackBusy={ackBusy}
          ackError={ackError}
          onAck={handleAck}
        />

        {/* ─── Lecture seule après échéance ─── */}
        {liveClosed ? (
          <div className="fo-fade-up">
            <div className="p-5 rounded-2xl mb-5 flex items-start gap-3" style={{ background: 'rgba(212,168,67,.07)', border: '1px solid rgba(212,168,67,.2)' }}>
              <div className="shrink-0 mt-0.5 w-8 h-8 rounded-xl flex items-center justify-center" style={{ background: 'rgba(212,168,67,.12)' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#D4A843" strokeWidth="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
              </div>
              <div className="leading-relaxed">
                <p className="text-sm font-semibold" style={{ color: '#D4A843' }}>
                  {closedReason === 'lien_expire' ? 'Ce lien a expiré' : 'La date limite est dépassée'}
                </p>
                <p className="text-sm mt-0.5" style={{ color: 'rgba(247,243,238,.78)' }}>
                  Votre réponse a bien été transmise et est désormais en lecture seule. Contactez le département média si une correction est nécessaire.
                </p>
                {deadlineLabel ? (
                  <p className="text-xs mt-1.5" style={{ color: 'rgba(160,170,195,.75)' }}>Date limite : {deadlineLabel}</p>
                ) : null}
              </div>
            </div>

            {refCode ? (
              <p className="mb-3 inline-block rounded-lg px-3 py-1.5 font-mono text-[11px]" style={{ background: 'rgba(255,255,255,.05)', border: '1px solid rgba(255,255,255,.1)', color: '#D4A843' }}>
                Référence : {refCode}
              </p>
            ) : null}

            <div className="rounded-2xl px-4 py-1 mb-6" style={{ background: 'rgba(255,255,255,.025)', border: '1px solid rgba(255,255,255,.07)' }}>
              <RecapContent data={recap} />
            </div>

            {brandFooter}
          </div>
        ) : (
          <>
            {/* ─── Barre de suivi : délai, brouillon, progression ─── */}
            <div className="fo-fade-up fo-stagger-3 p-4 rounded-2xl mb-5" style={{ background: 'rgba(255,255,255,.03)', border: '1px solid rgba(255,255,255,.07)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <span
                  className="inline-flex items-center gap-1.5 text-xs font-semibold"
                  style={{ color: deadlineInfo && (deadlineInfo.ts - now) < 6 * 3600 * 1000 ? '#f87171' : '#D4A843' }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>
                  {countdownLabel}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: savedAt ? '#6A96E8' : 'rgba(160,170,195,.55)' }}>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" /><polyline points="17 21 17 13 7 13 7 21" /><polyline points="7 3 7 8 15 8" /></svg>
                  {savedAt ? `Brouillon enregistré à ${formatSavedTime(savedAt)}` : 'Sauvegarde automatique activée'}
                </span>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,.08)' }}>
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{ width: `${progress}%`, background: 'linear-gradient(90deg, #6A96E8, #D4A843)' }}
                />
              </div>
              <div className="flex justify-between mt-1.5 text-[10px]" style={{ color: '#A0AAC3' }}>
                <span>Progression du formulaire</span>
                <span>{progress} %</span>
              </div>
            </div>

            {/* ─── Brouillon restauré ─── */}
            {draftRestored && savedAt ? (
              <div className="fo-slide-down mb-5 p-3.5 rounded-2xl flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3" style={{ background: 'rgba(106,150,232,.08)', border: '1px solid rgba(106,150,232,.2)' }}>
                <p className="flex-1 text-xs leading-relaxed" style={{ color: 'rgba(247,243,238,.82)' }}>
                  Brouillon local restauré (enregistré à {formatSavedTime(savedAt)}). Vous pouvez continuer là où vous en étiez.
                </p>
                <button
                  type="button"
                  onClick={discardDraft}
                  className="shrink-0 self-start sm:self-auto rounded-lg px-3 py-1.5 text-[11px] font-semibold fo-btn-press"
                  style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.12)', color: '#F7F3EE', cursor: 'pointer', fontFamily: 'inherit' }}
                >
                  Effacer le brouillon
                </button>
              </div>
            ) : null}

            {/* ─── Notice de délai ─── */}
            <div
              className="fo-fade-up fo-stagger-3 p-4 rounded-2xl mb-5 flex items-start gap-3"
              style={{
                background: 'linear-gradient(135deg, rgba(212,168,67,.08), rgba(212,168,67,.03))',
                border: '1px solid rgba(212,168,67,.15)',
                animation: 'fo-borderGlow 4s ease-in-out infinite',
              }}
            >
              <div className="shrink-0 mt-0.5 w-8 h-8 rounded-xl flex items-center justify-center" style={{ background: 'rgba(212,168,67,.12)' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#D4A843" strokeWidth="2"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /><line x1="12" y1="2" x2="12" y2="4" /><line x1="12" y1="20" x2="12" y2="22" /></svg>
              </div>
              <div style={{ lineHeight: 1.7 }}>
                <span className="text-sm font-semibold" style={{ color: '#D4A843' }}>Important</span>
                <span className="text-sm" style={{ color: 'rgba(247,243,238,.75)' }}> — Ce formulaire doit être rempli et envoyé au moins </span>
                <span className="text-sm font-semibold" style={{ color: '#D4A843' }}>une heure avant le culte</span>
                <span className="text-sm" style={{ color: 'rgba(247,243,238,.75)' }}>
                  , avec respect et diligence.{deadlineLabel ? <> Date limite : <span className="font-semibold" style={{ color: '#D4A843' }}>{deadlineLabel}</span>.</> : null} Vous pourrez modifier votre réponse jusqu'à ce délai.
                </span>
              </div>
            </div>

            {/* ─── Erreur ─── */}
            {error && (
              <div className="fo-slide-down p-3.5 rounded-2xl mb-4 flex items-start gap-2.5 text-sm" style={{ background: 'rgba(227,34,31,.08)', border: '1px solid rgba(227,34,31,.15)', color: '#f87171' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 mt-0.5"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={(e) => { e.preventDefault(); handleOpenRecap(); }} noValidate>
              {/* Section : Identité */}
              <div className="fo-fade-up fo-stagger-4 mb-8">
                <div className="flex items-center gap-3 mb-5">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'linear-gradient(135deg, rgba(212,168,67,.15), rgba(212,168,67,.05))', border: '1px solid rgba(212,168,67,.2)' }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#D4A843" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
                  </div>
                  <div>
                    <h2 className="text-lg font-bold" style={{ fontFamily: "'Playfair Display', serif", color: '#F7F3EE' }}>Identité de l'orateur</h2>
                    <p className="text-xs" style={{ color: '#A0AAC3' }}>Vos coordonnées et le nom tel qu'il apparaîtra sur le programme</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label htmlFor="fo-firstname" className="block text-xs font-semibold mb-2 uppercase tracking-wider" style={{ color: '#A0AAC3' }}>
                      Prénom <span style={{ color: '#E3221F' }}>*</span>
                    </label>
                    <input
                      id="fo-firstname" type="text" value={firstName} autoComplete="given-name"
                      onChange={(e) => setFirstName(e.target.value)} onBlur={() => touch('firstName')}
                      placeholder="Ex : Jean" required
                      className="w-full rounded-xl px-4 py-3.5 text-sm outline-none fo-input-focus"
                      style={showErr('firstName') && errors.firstName ? INPUT_ERROR_STYLE : INPUT_STYLE}
                    />
                    <FieldError message={showErr('firstName') ? errors.firstName : null} />
                  </div>
                  <div>
                    <label htmlFor="fo-lastname" className="block text-xs font-semibold mb-2 uppercase tracking-wider" style={{ color: '#A0AAC3' }}>
                      Nom de famille <span style={{ color: '#E3221F' }}>*</span>
                    </label>
                    <input
                      id="fo-lastname" type="text" value={lastName} autoComplete="family-name"
                      onChange={(e) => setLastName(e.target.value)} onBlur={() => touch('lastName')}
                      placeholder="Ex : Mabiala" required
                      className="w-full rounded-xl px-4 py-3.5 text-sm outline-none fo-input-focus"
                      style={showErr('lastName') && errors.lastName ? INPUT_ERROR_STYLE : INPUT_STYLE}
                    />
                    <FieldError message={showErr('lastName') ? errors.lastName : null} />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label htmlFor="fo-phone" className="block text-xs font-semibold mb-2 uppercase tracking-wider" style={{ color: '#A0AAC3' }}>
                      Téléphone / WhatsApp <span style={{ color: '#E3221F' }}>*</span>
                    </label>
                    <input
                      id="fo-phone" type="tel" inputMode="tel" value={phone} autoComplete="tel"
                      onChange={(e) => setPhone(e.target.value)}
                      onBlur={() => {
                        touch('phone');
                        const intl = normalizePhone(phone);
                        if (intl.length >= 9 && intl.length <= 15) setPhone(formatPhoneDisplay(intl));
                      }}
                      placeholder="0812 345 678"
                      className="w-full rounded-xl px-4 py-3.5 text-sm outline-none fo-input-focus"
                      style={showErr('phone') && errors.phone ? INPUT_ERROR_STYLE : INPUT_STYLE}
                    />
                    <FieldError message={showErr('phone') ? errors.phone : null} />
                    {!errors.phone && phoneIntl.length >= 9 ? (
                      <p className="mt-1.5 text-[11px]" style={{ color: 'rgba(160,170,195,.7)' }}>Enregistré : {formatPhoneDisplay(phoneIntl)}</p>
                    ) : null}
                  </div>
                  <div>
                    <label htmlFor="fo-email" className="block text-xs font-semibold mb-2 uppercase tracking-wider" style={{ color: '#A0AAC3' }}>
                      E-mail <span className="font-normal normal-case tracking-normal" style={{ color: 'rgba(160,170,195,.5)' }}>(optionnel)</span>
                    </label>
                    <input
                      id="fo-email" type="email" inputMode="email" value={email} autoComplete="email"
                      onChange={(e) => setEmail(e.target.value)} onBlur={() => touch('email')}
                      placeholder="nom@exemple.com"
                      className="w-full rounded-xl px-4 py-3.5 text-sm outline-none fo-input-focus"
                      style={showErr('email') && errors.email ? INPUT_ERROR_STYLE : INPUT_STYLE}
                    />
                    <FieldError message={showErr('email') ? errors.email : null} />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="fo-title" className="block text-xs font-semibold mb-2 uppercase tracking-wider" style={{ color: '#A0AAC3' }}>
                      Fonction / titre <span className="font-normal normal-case tracking-normal" style={{ color: 'rgba(160,170,195,.5)' }}>(optionnel)</span>
                    </label>
                    <input
                      id="fo-title" type="text" value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Ex : Pasteur, Évangéliste, Ancien…"
                      className="w-full rounded-xl px-4 py-3.5 text-sm outline-none fo-input-focus"
                      style={INPUT_STYLE}
                    />
                  </div>
                  <div>
                    <label htmlFor="fo-church" className="block text-xs font-semibold mb-2 uppercase tracking-wider" style={{ color: '#A0AAC3' }}>
                      Assemblée d'origine <span className="font-normal normal-case tracking-normal" style={{ color: 'rgba(160,170,195,.5)' }}>(optionnel)</span>
                    </label>
                    <input
                      id="fo-church" type="text" value={church}
                      onChange={(e) => setChurch(e.target.value)}
                      placeholder="Ex : Église Évangélique La Conquête"
                      className="w-full rounded-xl px-4 py-3.5 text-sm outline-none fo-input-focus"
                      style={INPUT_STYLE}
                    />
                  </div>
                </div>
              </div>

              {/* Section : Thème du message */}
              <div className="fo-fade-up fo-stagger-5 mb-8">
                <div className="flex items-center gap-3 mb-5">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'linear-gradient(135deg, rgba(106,150,232,.15), rgba(106,150,232,.05))', border: '1px solid rgba(106,150,232,.2)' }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6A96E8" strokeWidth="2"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" /></svg>
                  </div>
                  <div>
                    <h2 className="text-lg font-bold" style={{ fontFamily: "'Playfair Display', serif", color: '#F7F3EE' }}>Thème du message</h2>
                    <p className="text-xs" style={{ color: '#A0AAC3' }}>Le sujet central, la forme et la durée prévue de votre message</p>
                  </div>
                </div>

                <div className="mb-4">
                  <label htmlFor="fo-theme" className="block text-xs font-semibold mb-2 uppercase tracking-wider" style={{ color: '#A0AAC3' }}>
                    Thème principal <span style={{ color: '#E3221F' }}>*</span>
                  </label>
                  <input
                    id="fo-theme" type="text" value={theme}
                    onChange={(e) => setTheme(e.target.value)} onBlur={() => touch('theme')}
                    placeholder="Ex : La puissance de la prière" required
                    className="w-full rounded-xl px-4 py-3.5 text-sm outline-none fo-input-focus"
                    style={showErr('theme') && errors.theme ? INPUT_ERROR_STYLE : INPUT_STYLE}
                  />
                  <FieldError message={showErr('theme') ? errors.theme : null} />
                </div>

                <div className="mb-5">
                  <label htmlFor="fo-subtheme" className="block text-xs font-semibold mb-2 uppercase tracking-wider" style={{ color: '#A0AAC3' }}>
                    Sous-thème <span className="font-normal normal-case tracking-normal" style={{ color: 'rgba(160,170,195,.5)' }}>(optionnel)</span>
                  </label>
                  <input
                    id="fo-subtheme" type="text" value={subTheme}
                    onChange={(e) => setSubTheme(e.target.value)}
                    placeholder="Angle spécifique ou complément"
                    className="w-full rounded-xl px-4 py-3.5 text-sm outline-none fo-input-focus"
                    style={INPUT_STYLE}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
                  <div>
                    <p className="block text-xs font-semibold mb-2 uppercase tracking-wider" style={{ color: '#A0AAC3' }}>Type de message</p>
                    <div className="grid grid-cols-3 gap-2" role="group" aria-label="Type de message">
                      {(Object.keys(ORATOR_MESSAGE_TYPE_LABELS) as OratorMessageType[]).map((value) => {
                        const active = messageType === value;
                        return (
                          <button
                            key={value} type="button" onClick={() => setMessageType(value)} aria-pressed={active}
                            className="rounded-xl px-2 py-2.5 text-xs font-semibold fo-btn-press"
                            style={{
                              background: active ? 'rgba(212,168,67,.16)' : 'rgba(255,255,255,.03)',
                              border: `1.5px solid ${active ? 'rgba(212,168,67,.5)' : 'rgba(255,255,255,.1)'}`,
                              color: active ? '#E8C06A' : '#A0AAC3',
                              cursor: 'pointer', fontFamily: 'inherit',
                            }}
                          >
                            {ORATOR_MESSAGE_TYPE_LABELS[value]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <p className="block text-xs font-semibold mb-2 uppercase tracking-wider" style={{ color: '#A0AAC3' }}>Langue du message</p>
                    <div className="grid grid-cols-3 gap-2" role="group" aria-label="Langue du message">
                      {(Object.keys(ORATOR_LANGUAGE_LABELS) as OratorMessageLanguage[]).map((value) => {
                        const active = language === value;
                        return (
                          <button
                            key={value} type="button" onClick={() => setLanguage(value)} aria-pressed={active}
                            className="rounded-xl px-2 py-2.5 text-xs font-semibold fo-btn-press"
                            style={{
                              background: active ? 'rgba(106,150,232,.16)' : 'rgba(255,255,255,.03)',
                              border: `1.5px solid ${active ? 'rgba(106,150,232,.5)' : 'rgba(255,255,255,.1)'}`,
                              color: active ? '#9DBBFF' : '#A0AAC3',
                              cursor: 'pointer', fontFamily: 'inherit',
                            }}
                          >
                            {ORATOR_LANGUAGE_LABELS[value]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="max-w-[220px]">
                  <label htmlFor="fo-duration" className="block text-xs font-semibold mb-2 uppercase tracking-wider" style={{ color: '#A0AAC3' }}>
                    Durée estimée <span className="font-normal normal-case tracking-normal" style={{ color: 'rgba(160,170,195,.5)' }}>(minutes)</span>
                  </label>
                  <input
                    id="fo-duration" type="number" inputMode="numeric" min={5} max={240} step={5}
                    value={duration}
                    onChange={(e) => setDuration(e.target.value)} onBlur={() => touch('duration')}
                    placeholder="Ex : 35"
                    className="w-full rounded-xl px-4 py-3.5 text-sm outline-none fo-input-focus"
                    style={showErr('duration') && errors.duration ? INPUT_ERROR_STYLE : INPUT_STYLE}
                  />
                  <FieldError message={showErr('duration') ? errors.duration : null} />
                </div>
              </div>

              {/* Section : Versets bibliques */}
              <div className="fo-fade-up fo-stagger-6 mb-8">
                <div className="flex items-center gap-3 mb-5">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'linear-gradient(135deg, rgba(37,211,102,.15), rgba(37,211,102,.05))', border: '1px solid rgba(37,211,102,.2)' }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#25D366" strokeWidth="2"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" /></svg>
                  </div>
                  <div>
                    <h2 className="text-lg font-bold" style={{ fontFamily: "'Playfair Display', serif", color: '#F7F3EE' }}>Versets bibliques</h2>
                    <p className="text-xs" style={{ color: '#A0AAC3' }}>Autant de références que nécessaire — le texte (Louis Segond 1910) s'affiche automatiquement</p>
                  </div>
                </div>

                <div className="space-y-3">
                  {verses.map((row, i) => {
                    const rowErr = verseRowError(row);
                    const errVisible = Boolean(rowErr && showErr(`verse-${row.id}`));
                    const key = refKeyOf(row);
                    const book = bookOfRow(row);
                    return (
                      <div
                        key={row.id}
                        className="rounded-2xl p-3.5"
                        style={{
                          background: 'rgba(255,255,255,.02)',
                          border: `1px solid ${errVisible ? 'rgba(248,113,113,.45)' : 'rgba(255,255,255,.07)'}`,
                        }}
                      >
                        <div className="flex items-center gap-2 mb-2.5">
                          <span
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0"
                            style={{ background: 'rgba(37,211,102,.1)', color: '#25D366', border: '1px solid rgba(37,211,102,.18)' }}
                          >
                            {i + 1}
                          </span>
                          <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'rgba(160,170,195,.75)' }}>
                            Référence {i + 1}{row.book && row.chapter ? ` — ${verseLabel(row)}` : ''}
                          </span>
                          {verses.length > 1 && (
                            <button
                              type="button" onClick={() => removeVerse(row.id)}
                              aria-label={`Retirer le verset ${i + 1}`}
                              className="ml-auto w-7 h-7 rounded-lg flex items-center justify-center text-base fo-btn-press"
                              style={{ background: 'rgba(227,34,31,.06)', color: 'rgba(227,34,31,.6)', border: '1px solid rgba(227,34,31,.1)', cursor: 'pointer' }}
                            >
                              &times;
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,.8fr)_minmax(0,1fr)] gap-2">
                          <select
                            aria-label={`Livre du verset ${i + 1}`}
                            value={row.book}
                            onChange={(e) => {
                              const val = e.target.value;
                              const found = findBook(val);
                              updateVerse(row.id, { book: val, book_number: found?.n ?? null });
                              if (row.chapter || row.verses) touch(`verse-${row.id}`);
                            }}
                            onBlur={() => { if (row.chapter || row.verses) touch(`verse-${row.id}`); }}
                            className="w-full rounded-xl px-3 py-3 text-sm outline-none fo-input-focus"
                            style={{ ...INPUT_STYLE, colorScheme: 'dark' }}
                          >
                            <option value="" style={OPTION_STYLE}>Livre…</option>
                            {BIBLE_INDEX.map((b) => (
                              <option key={b.n} value={b.name} style={OPTION_STYLE}>{b.name}</option>
                            ))}
                          </select>
                          <input
                            aria-label={`Chapitre du verset ${i + 1}`}
                            type="text" inputMode="numeric" value={row.chapter}
                            onChange={(e) => updateVerse(row.id, { chapter: e.target.value.replace(/[^0-9]/g, '').slice(0, 3) })}
                            onBlur={() => { if (row.book || row.chapter || row.verses) touch(`verse-${row.id}`); }}
                            placeholder="Chapitre"
                            className="w-full rounded-xl px-3 py-3 text-sm outline-none fo-input-focus"
                            style={INPUT_STYLE}
                          />
                          <input
                            aria-label={`Versets du verset ${i + 1}`}
                            type="text" inputMode="numeric" value={row.verses}
                            onChange={(e) => updateVerse(row.id, { verses: e.target.value.replace(/[^0-9,\-\s]/g, '').slice(0, 30) })}
                            onBlur={() => { if (row.book || row.chapter || row.verses) touch(`verse-${row.id}`); }}
                            placeholder="Verset(s) ex. 16-18"
                            className="w-full rounded-xl px-3 py-3 text-sm outline-none fo-input-focus"
                            style={INPUT_STYLE}
                          />
                        </div>

                        <div className="mt-2">
                          {errVisible && rowErr ? (
                            <p className="text-[11px]" style={{ color: '#f87171' }}>{rowErr}</p>
                          ) : key ? (
                            row.textKey === key ? (
                              row.text ? (
                                <p className="text-[13px] leading-relaxed" style={{ color: 'rgba(247,243,238,.8)' }}>
                                  <span className="inline-block mr-2 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider align-middle" style={{ background: 'rgba(37,211,102,.1)', color: '#25D366', fontFamily: 'Poppins, sans-serif' }}>
                                    {book?.name ?? row.book} {Number(row.chapter)}:{row.verses.trim()}
                                  </span>
                                  <span style={{ fontFamily: "'Playfair Display', serif" }}>{row.text}</span>
                                </p>
                              ) : (
                                <p className="text-[11px]" style={{ color: 'rgba(160,170,195,.65)' }}>Aucun texte trouvé pour cette référence.</p>
                              )
                            ) : (
                              <p className="flex items-center gap-1.5 text-[11px]" style={{ color: 'rgba(160,170,195,.75)' }}>
                                <span className="inline-block w-3 h-3 border-2 border-transparent border-t-current rounded-full animate-spin" />
                                Chargement du texte (Louis Segond)…
                              </p>
                            )
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button" onClick={addVerse} disabled={verses.length >= MAX_VERSES}
                  className="mt-3 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium fo-btn-press disabled:opacity-40"
                  style={{ background: 'rgba(37,211,102,.06)', border: '1px dashed rgba(37,211,102,.28)', color: '#25D366', cursor: 'pointer', fontFamily: 'inherit' }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
                  Ajouter un verset
                </button>
                {verses.length >= MAX_VERSES ? (
                  <span className="ml-3 text-[11px]" style={{ color: 'rgba(160,170,195,.6)' }}>{MAX_VERSES} versets maximum</span>
                ) : null}
              </div>

              {/* Section : Grands points */}
              <div className="fo-fade-up fo-stagger-7 mb-8">
                <div className="flex items-center gap-3 mb-5">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'linear-gradient(135deg, rgba(212,168,67,.15), rgba(212,168,67,.05))', border: '1px solid rgba(212,168,67,.2)' }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#D4A843" strokeWidth="2"><line x1="8" y1="6" x2="21" y2="6" /><line x1="8" y1="12" x2="21" y2="12" /><line x1="8" y1="18" x2="21" y2="18" /><line x1="3" y1="6" x2="3.01" y2="6" /><line x1="3" y1="12" x2="3.01" y2="12" /><line x1="3" y1="18" x2="3.01" y2="18" /></svg>
                  </div>
                  <div>
                    <h2 className="text-lg font-bold" style={{ fontFamily: "'Playfair Display', serif", color: '#F7F3EE' }}>Grands points du message</h2>
                    <p className="text-xs" style={{ color: '#A0AAC3' }}>Structurez les parties clés de votre prédication</p>
                  </div>
                </div>

                <div className="space-y-3">
                  {points.map((pt, idx) => {
                    const ptErr = showErr(`point-${idx}`) ? errors[`point-${idx}`] : null;
                    return (
                      <div
                        key={idx}
                        className="relative rounded-2xl p-4 transition-all"
                        style={{
                          background: 'rgba(255,255,255,.02)',
                          border: `1px solid ${ptErr ? 'rgba(248,113,113,.45)' : 'rgba(255,255,255,.07)'}`,
                        }}
                      >
                        {points.length > 1 && (
                          <button
                            type="button" onClick={() => removePoint(idx)}
                            aria-label={`Retirer le point ${idx + 1}`}
                            className="absolute top-3 right-3 w-7 h-7 rounded-lg flex items-center justify-center text-base transition-all fo-btn-press"
                            style={{ background: 'rgba(227,34,31,.06)', color: 'rgba(227,34,31,.55)', border: '1px solid rgba(227,34,31,.1)', cursor: 'pointer' }}
                          >
                            &times;
                          </button>
                        )}
                        <div className="flex items-center gap-2.5 mb-2.5 pr-8">
                          <span
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0"
                            style={{ background: 'rgba(212,168,67,.1)', color: '#D4A843', border: '1px solid rgba(212,168,67,.18)' }}
                          >
                            {idx + 1}
                          </span>
                          <input
                            type="text" value={pt.title} onChange={(e) => updatePoint(idx, 'title', e.target.value)}
                            placeholder="Titre du point"
                            className="flex-1 rounded-xl px-4 py-3 text-sm outline-none fo-input-focus"
                            style={INPUT_STYLE}
                          />
                        </div>
                        <textarea
                          value={pt.description} onChange={(e) => updatePoint(idx, 'description', e.target.value)}
                          onBlur={() => touch(`point-${idx}`)}
                          placeholder="Description / sous-points (optionnel)"
                          rows={2}
                          className="w-full rounded-xl px-4 py-3 text-xs outline-none fo-input-focus resize-none"
                          style={INPUT_STYLE}
                        />
                        <FieldError message={ptErr} />
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button" onClick={addPoint} disabled={points.length >= MAX_POINTS}
                  className="mt-3 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium transition-all fo-btn-press disabled:opacity-40"
                  style={{ background: 'rgba(212,168,67,.06)', border: '1px dashed rgba(212,168,67,.28)', color: '#D4A843', cursor: 'pointer', fontFamily: 'inherit' }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
                  Ajouter un point
                </button>
                {points.length >= MAX_POINTS ? (
                  <span className="ml-3 text-[11px]" style={{ color: 'rgba(160,170,195,.6)' }}>{MAX_POINTS} points maximum</span>
                ) : null}
              </div>

              {/* Section : Informations complémentaires */}
              <div className="fo-fade-up fo-stagger-8 mb-8">
                <div className="flex items-center gap-3 mb-5">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'linear-gradient(135deg, rgba(247,243,238,.08), rgba(247,243,238,.02))', border: '1px solid rgba(247,243,238,.1)' }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#F7F3EE" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /></svg>
                  </div>
                  <div>
                    <h2 className="text-lg font-bold" style={{ fontFamily: "'Playfair Display', serif", color: '#F7F3EE' }}>Informations complémentaires</h2>
                    <p className="text-xs" style={{ color: '#A0AAC3' }}>Résumé et remarques pour l'équipe média</p>
                  </div>
                </div>

                <div className="mb-4">
                  <label htmlFor="fo-summary" className="block text-xs font-semibold mb-2 uppercase tracking-wider" style={{ color: '#A0AAC3' }}>
                    Résumé du message <span className="font-normal normal-case tracking-normal" style={{ color: 'rgba(160,170,195,.5)' }}>(optionnel)</span>
                  </label>
                  <textarea
                    id="fo-summary" value={summary} onChange={(e) => setSummary(e.target.value)}
                    placeholder="Un résumé de votre message pour l'équipe média…"
                    rows={4}
                    className="w-full rounded-xl px-4 py-3.5 text-sm outline-none fo-input-focus resize-y"
                    style={{ ...INPUT_STYLE, minHeight: 100 }}
                  />
                </div>

                <div>
                  <label htmlFor="fo-remarks" className="block text-xs font-semibold mb-2 uppercase tracking-wider" style={{ color: '#A0AAC3' }}>
                    Remarques / avis <span className="font-normal normal-case tracking-normal" style={{ color: 'rgba(160,170,195,.5)' }}>(optionnel)</span>
                  </label>
                  <textarea
                    id="fo-remarks" value={remarks} onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Informations complémentaires pour le département média…"
                    rows={3}
                    className="w-full rounded-xl px-4 py-3.5 text-sm outline-none fo-input-focus resize-y"
                    style={INPUT_STYLE}
                  />
                </div>
              </div>
            </form>

            {brandFooter}
          </>
        )}
      </div>

      {/* ═══════════════════════════════════════════════════════════
          BARRE D'ACTION FIXE (formulaire ouvert uniquement)
          ═══════════════════════════════════════════════════════════ */}
      {!liveClosed && (
        <div
          className="fixed bottom-0 left-0 right-0 z-40 fo-fade-in"
          style={{
            background: 'rgba(6,13,29,.94)',
            backdropFilter: 'blur(24px) saturate(1.4)',
            borderTop: '1px solid rgba(255,255,255,.06)',
            padding: '14px 16px',
          }}
        >
          <div className="max-w-2xl mx-auto flex gap-3">
            <button
              type="button" onClick={sendViaWhatsApp}
              className="flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl text-sm font-semibold fo-btn-press"
              style={{
                background: 'rgba(37,211,102,.1)',
                border: '1.5px solid rgba(37,211,102,.2)',
                color: '#25D366',
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" /></svg>
              <span className="hidden sm:inline">WhatsApp</span>
            </button>

            <button
              type="button"
              onClick={handleOpenRecap}
              disabled={submitting}
              className="flex-1 flex items-center justify-center gap-2.5 py-3.5 rounded-2xl text-sm font-bold fo-btn-press disabled:opacity-50"
              style={{
                background: submitting ? '#b8942f' : 'linear-gradient(135deg, #D4A843 0%, #c49a3a 50%, #b8922f 100%)',
                color: '#0F2147',
                border: 'none',
                cursor: submitting ? 'not-allowed' : 'pointer',
                fontFamily: 'inherit',
                boxShadow: submitting ? 'none' : '0 4px 20px rgba(212,168,67,.25)',
              }}
            >
              {submitting ? (
                <>
                  <span className="inline-block w-4 h-4 border-2 border-transparent border-t-current rounded-full animate-spin" />
                  Envoi en cours…
                </>
              ) : (
                <>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg>
                  Vérifier et envoyer
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════
          RÉCAPITULATIF AVANT ENVOI
          ═══════════════════════════════════════════════════════════ */}
      {showRecap && !liveClosed && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Vérifier avant l'envoi">
          <div className="absolute inset-0" style={{ background: 'rgba(3,7,18,.78)', backdropFilter: 'blur(6px)' }} onClick={() => { if (!submitting) setShowRecap(false); }} />
          <div
            className="relative w-full sm:max-w-2xl max-h-[92vh] sm:max-h-[86vh] overflow-y-auto fo-scale-in rounded-t-3xl sm:rounded-3xl p-5 sm:p-7"
            style={{ background: 'linear-gradient(160deg, #0F2147, #0B1730)', border: '1px solid rgba(212,168,67,.22)' }}
          >
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] mb-1" style={{ color: '#D4A843' }}>Étape finale</p>
                <h2 className="text-xl sm:text-2xl font-bold" style={{ fontFamily: "'Playfair Display', serif", color: '#F7F3EE' }}>Vérifier avant l'envoi</h2>
                <p className="text-xs mt-1" style={{ color: '#A0AAC3' }}>Relisez votre formulaire. Vous pourrez encore le modifier jusqu'à la date limite.</p>
              </div>
              <button
                type="button" onClick={() => { if (!submitting) setShowRecap(false); }} disabled={submitting}
                aria-label="Fermer"
                className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-lg disabled:opacity-40"
                style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.1)', color: '#A0AAC3', cursor: 'pointer' }}
              >
                &times;
              </button>
            </div>

            <div className="rounded-2xl px-4 py-1 mb-4" style={{ background: 'rgba(6,13,29,.45)', border: '1px solid rgba(255,255,255,.07)' }}>
              <RecapContent data={recap} />
            </div>

            {error && (
              <div className="mb-4 p-3.5 rounded-2xl flex items-start gap-2.5 text-sm" style={{ background: 'rgba(227,34,31,.08)', border: '1px solid rgba(227,34,31,.18)', color: '#f87171' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 mt-0.5"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button" onClick={() => { setShowRecap(false); setError(null); }} disabled={submitting}
                className="sm:flex-1 px-5 py-3.5 rounded-2xl text-sm font-semibold fo-btn-press disabled:opacity-40"
                style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.12)', color: '#F7F3EE', cursor: 'pointer', fontFamily: 'inherit' }}
              >
                Modifier
              </button>
              <button
                type="button" onClick={handleSubmit} disabled={submitting}
                className="sm:flex-[1.4] flex items-center justify-center gap-2.5 px-5 py-3.5 rounded-2xl text-sm font-bold fo-btn-press disabled:opacity-50"
                style={{ background: submitting ? '#b8942f' : 'linear-gradient(135deg, #D4A843 0%, #c49a3a 50%, #b8922f 100%)', color: '#0F2147', border: 'none', cursor: submitting ? 'not-allowed' : 'pointer', fontFamily: 'inherit', boxShadow: submitting ? 'none' : '0 4px 20px rgba(212,168,67,.25)' }}
              >
                {submitting ? (
                  <>
                    <span className="inline-block w-4 h-4 border-2 border-transparent border-t-current rounded-full animate-spin" />
                    Envoi en cours…
                  </>
                ) : (
                  <>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg>
                    Envoyer maintenant
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
