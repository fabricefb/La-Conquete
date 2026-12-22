import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Share2, Download, Copy, Check, ChevronDown, Facebook } from '../lib/icons';
import {
  getDailyVerse, verseShareText, verseShareLink, resolveBgSrc, resolveBgColor,
  ensureVerseFont, type DailyVerse, type VerseDayConfig,
} from '../lib/verseDay';
import { CHURCH } from '../lib/church';
import { useToast } from '../contexts/ToastContext';

/* Accent bleu de la carte, fidèle à la maquette de référence fournie
   (guillemets et mots surlignés bleus sur fond sombre). */
export const VERSE_ACCENT = '#4f7cff';

/* Surligne les noms divins (gras + accent), comme sur la maquette de référence. */
const DIVINE_NAME = /(l['’]Éternel|Jésus-Christ|Jésus|Christ|Seigneur|Dieu tout-puissant|Dieu|Sauveur|Esprit Saint|Esprit de Dieu|Esprit)/gi;

export interface HighlightSegment { str: string; hl: boolean }

export function highlightSegments(text: string): HighlightSegment[] {
  const out: HighlightSegment[] = [];
  let last = 0;
  for (const m of text.matchAll(DIVINE_NAME)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ str: text.slice(last, idx), hl: false });
    out.push({ str: m[0], hl: true });
    last = idx + m[0].length;
  }
  if (last < text.length) out.push({ str: text.slice(last), hl: false });
  return out;
}

export function HighlightedVerse({
  text, className, accent = VERSE_ACCENT, color, font,
}: { text: string; className?: string; accent?: string; color?: string; font?: string }) {
  const parts = useMemo(() => highlightSegments(text), [text]);
  const style: CSSProperties = {};
  if (color) style.color = color;
  if (font) style.fontFamily = fontStack(font);
  return (
    <p className={className} style={Object.keys(style).length ? style : undefined}>
      {parts.map((p, i) => (p.hl
        ? <span key={i} className="font-semibold" style={{ color: accent }}>{p.str}</span>
        : <span key={i}>{p.str}</span>))}
    </p>
  );
}

function fontStack(font: string): string {
  return `"${font}", Georgia, "Times New Roman", serif`;
}

interface VerseCardVisualProps {
  verse: DailyVerse;
  config: VerseDayConfig;
  className?: string;
}

/* Le visuel pur de la carte (réutilisé : aperçu back-office, image partagée).
   Le fond, l'overlay, la police et les couleurs sont pilotés par la config. */
export function VerseCardVisual({ verse, config, className = '' }: VerseCardVisualProps) {
  const bgSrc = resolveBgSrc(config.bg);
  const bgColor = resolveBgColor(config.bg) ?? '#070932';
  const opacity = Math.min(100, Math.max(0, config.overlay_opacity)) / 100;
  const ornamentOpacity = Math.min(80, Math.max(0, config.ornament_opacity)) / 100;
  const ornamentFade = Math.min(100, Math.max(0, config.ornament_fade));
  const layerTransform = (x: number, y: number, scale: number) =>
    `translate(${x}%, ${y}%) scale(${Math.max(0.2, scale / 100)})`;

  useEffect(() => { void ensureVerseFont(config.font); }, [config.font]);

  return (
    <div
      className={`relative overflow-hidden rounded-3xl shadow-2xl shadow-black/50 ${className}`}
      style={{ aspectRatio: '4 / 5', backgroundColor: bgColor, fontFamily: fontStack(config.font), color: config.text_color }}
    >
      {bgSrc && (
        <img
          src={bgSrc}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover"
          style={{
            objectPosition: `${50 + config.bg_x}% ${50 + config.bg_y}%`,
            transform: `scale(${config.bg_scale / 100})`,
            transformOrigin: 'center',
          }}
          loading="lazy"
        />
      )}
      {/* Overlay unique : la même couleur + opacité par-dessus tout fond
          (image par défaut, photo importée ou couleur unie). */}
      <div
        className="absolute inset-0"
        style={{ backgroundColor: config.overlay_color, opacity }}
      />
      <div
        className="absolute inset-0"
        style={{ background: 'linear-gradient(180deg, rgba(4,8,28,0.35) 0%, rgba(4,8,28,0) 35%, rgba(4,8,28,0.55) 100%)' }}
      />
      {/* Ornement PNG transparent, sous le texte et au-dessus du fond.
          Le fondu linéaire part du bas pour souder l'ornement au fond. */}
      {config.ornament && (
        <img
          src={config.ornament}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-contain"
          style={{
            opacity: ornamentOpacity,
            transform: layerTransform(config.ornament_x, config.ornament_y, config.ornament_scale),
            transformOrigin: 'center',
            ...(ornamentFade > 0
              ? {
                  WebkitMaskImage: `linear-gradient(to top, transparent 0%, #000 ${ornamentFade}%)`,
                  maskImage: `linear-gradient(to top, transparent 0%, #000 ${ornamentFade}%)`,
                }
              : {}),
          }}
        />
      )}

      <div className="relative z-10 flex h-full flex-col px-7 py-6 sm:px-9 sm:py-7">
        {/* Logo centré, comme sur la maquette */}
        <div
          className="flex justify-center"
          style={{
            transform: layerTransform(config.logo_x, config.logo_y, config.logo_scale),
            transformOrigin: 'center',
          }}
        >
          <img
            src="/logo-conquete.png"
            alt={CHURCH.shortName}
            className="h-11 w-auto drop-shadow-[0_2px_10px_rgba(0,0,0,0.55)] sm:h-14"
          />
        </div>

        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <div
            className="flex w-full flex-col items-center"
            style={{
              transform: layerTransform(config.text_x, config.text_y, config.text_scale),
              transformOrigin: 'center',
            }}
          >
            <span
              aria-hidden="true"
              className="font-serif text-6xl font-bold leading-[0.55] sm:text-7xl"
              style={{ color: config.accent_color }}
            >
              &ldquo;
            </span>
            <HighlightedVerse
              text={`« ${verse.text} »`}
              accent={config.accent_color}
              color={config.text_color}
              className="mt-4 text-[15px] font-medium leading-relaxed sm:text-lg"
            />
            {verse.reference && (
              <p className="mt-6 text-[13px] font-semibold sm:text-sm" style={{ color: config.text_color }}>
                <span
                  className="inline-block border-b pb-1.5"
                  style={{ borderColor: config.accent_color }}
                >
                  {verse.reference}
                </span>
              </p>
            )}
            {verse.note && (
              <p
                className="mt-4 max-w-[36ch] text-xs italic leading-relaxed"
                style={{ color: config.text_color, opacity: 0.82 }}
              >
                {verse.note}
              </p>
            )}
          </div>
          {config.signature && (
            <p
              className="mt-4 text-lg italic"
              style={{
                color: config.text_color,
                opacity: 0.92,
                transform: layerTransform(config.signature_x, config.signature_y, config.signature_scale),
                transformOrigin: 'center',
              }}
            >
              {config.signature}
            </p>
          )}
        </div>

        {/* Bandeau bas : cercle blanc + libellé */}
        <div
          className="flex justify-center"
          style={{
            transform: layerTransform(config.ribbon_x, config.ribbon_y, config.ribbon_scale),
            transformOrigin: 'center',
          }}
        >
          <span
            className="inline-flex w-full max-w-[380px] items-center gap-3 rounded-full py-2 pl-2 pr-7 shadow-[0_10px_24px_-12px_rgba(0,0,0,0.7)]"
            style={{ backgroundColor: config.ribbon_color }}
          >
            <span className="h-9 w-9 shrink-0 rounded-full bg-white" />
            <span className="flex-1 text-center font-sans text-[17px] font-extrabold italic text-white">
              {config.ribbon_label}
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════ Export PNG (statut/story) ═══════════════════════ */

const EXPORT_W = 1080;
const EXPORT_H = 1350;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image de fond indisponible'));
    img.src = src;
  });
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

interface RichWord { text: string; hl: boolean }

function richWords(text: string): RichWord[] {
  const words: RichWord[] = [];
  for (const seg of highlightSegments(text)) {
    for (const word of seg.str.split(/\s+/)) {
      if (word) words.push({ text: word, hl: seg.hl });
    }
  }
  return words;
}

function wrapRich(
  ctx: CanvasRenderingContext2D,
  words: RichWord[],
  maxWidth: number,
  normalFont: string,
  boldFont: string,
): RichWord[][] {
  ctx.font = normalFont;
  const space = ctx.measureText(' ').width;
  const lines: RichWord[][] = [];
  let line: RichWord[] = [];
  let width = 0;
  for (const word of words) {
    ctx.font = word.hl ? boldFont : normalFont;
    const w = ctx.measureText(word.text).width;
    const next = line.length ? width + space + w : w;
    if (next > maxWidth && line.length) {
      lines.push(line);
      line = [word];
      width = w;
    } else {
      line.push(word);
      width = next;
    }
  }
  if (line.length) lines.push(line);
  return lines;
}

function drawRichLines(
  ctx: CanvasRenderingContext2D,
  lines: RichWord[][],
  cx: number,
  top: number,
  lineHeight: number,
  normalFont: string,
  boldFont: string,
  color: string,
  accent: string,
): number {
  ctx.textAlign = 'left';
  ctx.font = normalFont;
  const space = ctx.measureText(' ').width;
  let y = top;
  for (const line of lines) {
    const widths = line.map((word) => {
      ctx.font = word.hl ? boldFont : normalFont;
      return ctx.measureText(word.text).width;
    });
    const total = widths.reduce((a, b) => a + b, 0) + space * (line.length - 1);
    let x = cx - total / 2;
    line.forEach((word, i) => {
      ctx.font = word.hl ? boldFont : normalFont;
      ctx.fillStyle = word.hl ? accent : color;
      ctx.fillText(word.text, x, y);
      x += widths[i] + space;
    });
    y += lineHeight;
  }
  return y;
}

/** Dessine la carte 1080×1350 telle qu'on la voit, pour la publier en statut. */
export async function renderVerseCardPng(verse: DailyVerse, config: VerseDayConfig): Promise<Blob> {
  await ensureVerseFont(config.font);
  const canvas = document.createElement('canvas');
  canvas.width = EXPORT_W;
  canvas.height = EXPORT_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas indisponible');

  const bgSrc = resolveBgSrc(config.bg, true);
  const bgColor = resolveBgColor(config.bg) ?? '#070932';

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, EXPORT_W, EXPORT_H);
  if (bgSrc) {
    const img = await loadImage(bgSrc);
    const scale = Math.max(EXPORT_W / img.width, EXPORT_H / img.height) * (config.bg_scale / 100);
    const w = img.width * scale;
    const h = img.height * scale;
    const posX = (50 + config.bg_x) / 100;
    const posY = (50 + config.bg_y) / 100;
    ctx.drawImage(img, (EXPORT_W - w) * posX, (EXPORT_H - h) * posY, w, h);
  }

  ctx.globalAlpha = Math.min(100, Math.max(0, config.overlay_opacity)) / 100;
  ctx.fillStyle = config.overlay_color;
  ctx.fillRect(0, 0, EXPORT_W, EXPORT_H);
  ctx.globalAlpha = 1;

  const grad = ctx.createLinearGradient(0, 0, 0, EXPORT_H);
  grad.addColorStop(0, 'rgba(4,8,28,0.35)');
  grad.addColorStop(0.35, 'rgba(4,8,28,0)');
  grad.addColorStop(1, 'rgba(4,8,28,0.55)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, EXPORT_W, EXPORT_H);

  // Ornement transparent, centré sur la carte, avec fondu bas → haut.
  if (config.ornament) {
    try {
      const orn = await loadImage(config.ornament);
      const box = EXPORT_W * 0.86;
      const scale = Math.min(box / orn.width, (EXPORT_H * 0.86) / orn.height)
        * (config.ornament_scale / 100);
      const w = orn.width * scale;
      const h = orn.height * scale;
      const layer = document.createElement('canvas');
      layer.width = Math.max(1, Math.round(w));
      layer.height = Math.max(1, Math.round(h));
      const lctx = layer.getContext('2d');
      if (lctx) {
        lctx.drawImage(orn, 0, 0, layer.width, layer.height);
        const fade = Math.min(100, Math.max(0, config.ornament_fade));
        if (fade > 0) {
          lctx.globalCompositeOperation = 'destination-out';
          const g = lctx.createLinearGradient(0, layer.height, 0, 0);
          g.addColorStop(0, 'rgba(0,0,0,1)');
          g.addColorStop(fade / 100, 'rgba(0,0,0,0)');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          lctx.fillStyle = g;
          lctx.fillRect(0, 0, layer.width, layer.height);
          lctx.globalCompositeOperation = 'source-over';
        }
        ctx.globalAlpha = Math.min(80, Math.max(0, config.ornament_opacity)) / 100;
        ctx.drawImage(
          layer,
          (EXPORT_W - w) / 2 + (EXPORT_W * config.ornament_x) / 100,
          (EXPORT_H - h) / 2 + (EXPORT_H * config.ornament_y) / 100,
        );
        ctx.globalAlpha = 1;
      }
    } catch { /* ornement facultatif */ }
  }

  // Logo centré
  try {
    const logo = await loadImage('/logo-conquete.png');
    const logoW = 300 * (config.logo_scale / 100);
    const logoH = (logo.height / logo.width) * logoW;
    ctx.drawImage(
      logo,
      (EXPORT_W - logoW) / 2 + (EXPORT_W * config.logo_x) / 100,
      78 + (EXPORT_H * config.logo_y) / 100,
      logoW,
      logoH,
    );
  } catch { /* logo facultatif */ }

  const cx = EXPORT_W / 2;
  const serif = `"${config.font}", Georgia, "Times New Roman", serif`;

  // Texte du verset, mots divins en gras et en accent
  const words = richWords(`« ${verse.text} »`);
  let size = 46;
  let lines = wrapRich(ctx, words, EXPORT_W - 200, `400 ${size}px ${serif}`, `700 ${size}px ${serif}`);
  while (lines.length > 10 && size > 28) {
    size -= 2;
    lines = wrapRich(ctx, words, EXPORT_W - 200, `400 ${size}px ${serif}`, `700 ${size}px ${serif}`);
  }
  const lineHeight = size * 1.34;

  // Bloc texte centré verticalement entre le logo et le bandeau.
  const ribbonH = 92;
  const ribbonY = EXPORT_H - 96 - ribbonH;
  const contentTop = 260;
  const contentBottom = ribbonY - 46;
  const noteFont = `italic 26px ${serif}`;
  ctx.font = noteFont;
  const noteLines = verse.note ? wrapLines(ctx, verse.note, EXPORT_W - 300).slice(0, 4) : [];
  const noteHeight = noteLines.length ? noteLines.length * 36 + 16 : 0;
  const refHeight = verse.reference ? 78 : 0;
  const signatureHeight = config.signature ? 58 : 0;
  const blockHeight = 130 + lines.length * lineHeight + refHeight + noteHeight + signatureHeight;
  let y = contentTop + Math.max(0, (contentBottom - contentTop - blockHeight) / 2);

  const textPivotY = (contentTop + contentBottom) / 2;
  ctx.save();
  ctx.translate(
    cx + (EXPORT_W * config.text_x) / 100,
    textPivotY + (EXPORT_H * config.text_y) / 100,
  );
  ctx.scale(config.text_scale / 100, config.text_scale / 100);
  ctx.translate(-cx, -textPivotY);

  // Guillemets
  ctx.fillStyle = config.accent_color;
  ctx.font = `700 170px ${serif}`;
  ctx.textAlign = 'center';
  ctx.fillText('“', cx, y + 96);
  y += 130;

  y = drawRichLines(
    ctx, lines, cx, y,
    lineHeight,
    `400 ${size}px ${serif}`, `700 ${size}px ${serif}`,
    config.text_color, config.accent_color,
  );

  // Référence + filet fin
  let cursor = y + 26;
  if (verse.reference) {
    ctx.textAlign = 'center';
    ctx.fillStyle = config.text_color;
    ctx.font = `600 32px ${serif}`;
    ctx.fillText(verse.reference, cx, cursor);
    const refWidth = ctx.measureText(verse.reference).width + 40;
    cursor += 18;
    ctx.fillStyle = config.accent_color;
    ctx.fillRect(cx - refWidth / 2, cursor, refWidth, 2);
    cursor += 50;
  }

  // Commentaire court
  if (noteLines.length) {
    ctx.fillStyle = config.text_color;
    ctx.globalAlpha = 0.82;
    ctx.font = noteFont;
    ctx.textAlign = 'center';
    for (const line of noteLines) {
      ctx.fillText(line, cx, cursor);
      cursor += 36;
    }
    ctx.globalAlpha = 1;
    cursor += 16;
  }
  ctx.restore();

  // Signature
  if (config.signature) {
    const signatureY = cursor + 8;
    ctx.save();
    ctx.translate(
      cx + (EXPORT_W * config.signature_x) / 100,
      signatureY + (EXPORT_H * config.signature_y) / 100,
    );
    ctx.scale(config.signature_scale / 100, config.signature_scale / 100);
    ctx.translate(-cx, -signatureY);
    ctx.fillStyle = config.text_color;
    ctx.globalAlpha = 0.92;
    ctx.font = `italic 40px ${serif}`;
    ctx.textAlign = 'center';
    ctx.fillText(config.signature, cx, signatureY);
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // Bandeau bas : cercle blanc + libellé
  const ribbonW = 640;
  ctx.save();
  ctx.translate(
    cx + (EXPORT_W * config.ribbon_x) / 100,
    ribbonY + ribbonH / 2 + (EXPORT_H * config.ribbon_y) / 100,
  );
  ctx.scale(config.ribbon_scale / 100, config.ribbon_scale / 100);
  ctx.translate(-cx, -(ribbonY + ribbonH / 2));
  ctx.beginPath();
  ctx.roundRect(cx - ribbonW / 2, ribbonY, ribbonW, ribbonH, ribbonH / 2);
  ctx.fillStyle = config.ribbon_color;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx - ribbonW / 2 + 16 + 30, ribbonY + ribbonH / 2, 30, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `italic 800 40px Poppins, "Segoe UI", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(config.ribbon_label, cx + 34, ribbonY + 60);
  ctx.restore();

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Export impossible'))), 'image/png');
  });
}

/* ═══════════════════════ Bloc public : citation + partage ═══════════════════════ */

interface VerseQuoteProps {
  config: VerseDayConfig;
  className?: string;
}

/** Design citation (comme l'ancien verset de l'accueil) : le texte, la
    référence, puis un seul bouton de partage qui propose WhatsApp,
    Facebook, la copie du lien ou l'image pour statut. */
export function VerseQuote({ config, className = '' }: VerseQuoteProps) {
  const { addToast } = useToast();
  const [verse, setVerse] = useState<DailyVerse | null>(null);
  const [error, setError] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    getDailyVerse(config)
      .then((v) => { if (!cancelled) setVerse(v); })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [config]);

  useEffect(() => { void ensureVerseFont(config.font); }, [config.font]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function handleShareImage() {
    if (!verse || exporting) return;
    setExporting(true);
    try {
      const blob = await renderVerseCardPng(verse, config);
      const file = new File([blob], 'verset-du-jour.png', { type: 'image/png' });
      const text = verseShareText(verse);
      const nav = navigator as Navigator & { canShare?: (data: { files: File[] }) => boolean };
      if (typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text, title: `Verset du jour — ${CHURCH.shortName}` });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'verset-du-jour.png';
        a.click();
        URL.revokeObjectURL(url);
        addToast('Image téléchargée — publie-la en statut avec le texte et le lien.', 'success');
      }
      setOpen(false);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        addToast('Image impossible à préparer — réessaie.', 'error');
      }
    } finally {
      setExporting(false);
    }
  }

  async function handleCopy() {
    if (!verse) return;
    try {
      await navigator.clipboard.writeText(verseShareText(verse));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
      setOpen(false);
    } catch {
      addToast('Copie impossible', 'error');
    }
  }

  if (error) return null;
  if (!verse) {
    return (
      <div className={`mx-auto max-w-3xl animate-pulse space-y-4 ${className}`}>
        <div className="mx-auto h-3 w-2/3 rounded bg-white/5" />
        <div className="mx-auto h-3 w-1/2 rounded bg-white/5" />
        <div className="mx-auto h-3 w-24 rounded bg-white/5" />
      </div>
    );
  }

  const waText = encodeURIComponent(verseShareText(verse));
  const fbUrl = encodeURIComponent(verseShareLink());

  return (
    <div className={`mx-auto max-w-3xl text-center ${className}`} style={{ fontFamily: fontStack(config.font) }}>
      <HighlightedVerse
        text={`« ${verse.text} »`}
        accent={config.accent_color}
        color={config.text_color}
        font={config.font}
        className="verse-quote text-xl leading-relaxed sm:text-2xl"
      />
      <p
        className="mt-5 text-[11px] font-semibold uppercase tracking-[0.22em]"
        style={{ color: config.accent_color }}
      >
        {verse.reference ? `— ${verse.reference}` : ''}
      </p>
      {verse.note && (
        <p className="mx-auto mt-4 max-w-xl text-sm italic text-cream/80" style={{ color: config.text_color }}>
          {verse.note}
        </p>
      )}
      {config.signature && (
        <p className="mt-4 text-lg italic text-cream/85" style={{ color: config.text_color }}>
          {config.signature}
        </p>
      )}

      <div className="relative mt-6 flex justify-center" ref={menuRef}>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="menu"
          className="btn-primary inline-flex items-center gap-2 px-6 py-3 text-xs font-semibold uppercase tracking-[0.14em]"
        >
          <Share2 className="h-4 w-4" />
          Partager
          <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>

        {open && (
          <div
            role="menu"
            className="glass absolute top-full z-30 mt-3 w-64 overflow-hidden rounded-xl border border-line p-1.5 text-left shadow-2xl shadow-black/50"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => void handleShareImage()}
              disabled={exporting}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-cream transition-colors hover:bg-white/5 disabled:opacity-60"
            >
              <Download className="h-4 w-4 text-accent-500" />
              {exporting ? 'Préparation…' : 'Image pour statut / story'}
            </button>
            <a
              role="menuitem"
              href={`https://wa.me/?text=${waText}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-cream transition-colors hover:bg-white/5"
            >
              <Share2 className="h-4 w-4 text-accent-500" />
              WhatsApp
            </a>
            <a
              role="menuitem"
              href={`https://www.facebook.com/sharer/sharer.php?u=${fbUrl}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-cream transition-colors hover:bg-white/5"
            >
              <Facebook className="h-4 w-4 text-accent-500" />
              Facebook
            </a>
            <button
              type="button"
              role="menuitem"
              onClick={() => void handleCopy()}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-cream transition-colors hover:bg-white/5"
            >
              {copied ? <Check className="h-4 w-4 text-green-400" /> : <Copy className="h-4 w-4 text-accent-500" />}
              {copied ? 'Copié' : 'Copier le texte et le lien'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
