import { useCallback, useRef, useState, type ChangeEvent } from 'react';
import { Film, Upload, X } from 'lucide-react';
import { uploadFile, validateFile } from '../../lib/storage';
import { useToast } from '../../contexts/ToastContext';

/* ═══════════════════════════════════════════════════════════════════
   VIDÉO DE HÉRO — envoi d'un petit clip de fond
   ───────────────────────────────────────────────────────────────────
   On accepte un MP4 (H.264) ou un WebM court. La lecture publique est
   muette, en boucle, et ne démarre que sur la diapositive visible : le
   clip ne pèse donc pas sur le chargement des autres.
   ═══════════════════════════════════════════════════════════════════ */

const ACCEPT = ['video/mp4', 'video/webm'];

interface VideoUploadProps {
  value?: string;
  onChange: (url: string) => void;
  label?: string;
  folder?: string;
  maxSizeMB?: number;
  disabled?: boolean;
}

export default function VideoUpload({
  value = '',
  onChange,
  label = 'Vidéo de fond',
  folder = 'videos',
  maxSizeMB = 12,
  disabled = false,
}: VideoUploadProps) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const { addToast } = useToast();

  const processFile = useCallback(
    async (file: File) => {
      setError(null);
      const validationError = validateFile(file, { accept: ACCEPT, maxSizeMB });
      if (validationError) {
        setError(validationError);
        addToast(validationError, 'error');
        return;
      }

      setUploading(true);
      try {
        const publicUrl = await uploadFile(file, folder);
        onChange(publicUrl);
        addToast('Vidéo envoyée', 'success');
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Échec de l'envoi de la vidéo.";
        setError(message);
        addToast(message, 'error');
      } finally {
        setUploading(false);
      }
    },
    [folder, maxSizeMB, onChange, addToast],
  );

  const handleFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (file) void processFile(file);
      event.target.value = '';
    },
    [processFile],
  );

  const applyUrl = useCallback(() => {
    const url = urlInput.trim();
    if (!url) return;
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      setError("L'adresse doit commencer par http:// ou https://");
      return;
    }
    setError(null);
    setUrlInput('');
    onChange(url);
    addToast('Vidéo appliquée', 'success');
  }, [urlInput, onChange, addToast]);

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-cream/70">{label}</span>
        {value && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setError(null);
            }}
            disabled={disabled}
            className="flex items-center gap-1 text-[10px] text-muted transition-colors hover:text-red-400 disabled:opacity-40"
          >
            <X className="h-3 w-3" /> Retirer
          </button>
        )}
      </div>

      {value && (
        <div className="overflow-hidden rounded-xl border border-line bg-black">
          <video
            key={value}
            src={value}
            controls
            muted
            loop
            playsInline
            preload="metadata"
            className="h-40 w-full object-contain"
          />
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT.join(',')}
        onChange={handleFileChange}
        className="hidden"
      />

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={disabled || uploading}
          className="flex items-center gap-2 rounded-xl border border-line bg-white/5 px-3 py-2.5 text-xs font-medium text-cream transition-colors hover:border-amber-500/40 hover:bg-white/10 disabled:opacity-40"
        >
          {uploading ? (
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-amber-400 border-t-transparent" />
          ) : (
            <Upload className="h-3.5 w-3.5" />
          )}
          {uploading ? 'Envoi…' : 'Choisir une vidéo'}
        </button>

        <div className="flex min-w-[180px] flex-1 gap-2">
          <input
            type="url"
            value={urlInput}
            onChange={(event) => setUrlInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                applyUrl();
              }
            }}
            disabled={disabled}
            placeholder="ou collez un lien .mp4 / .webm"
            className="input-surface min-w-0 flex-1 px-3 py-2.5 text-xs disabled:opacity-50"
          />
          <button
            type="button"
            onClick={applyUrl}
            disabled={disabled || !urlInput.trim()}
            className="shrink-0 rounded-xl border border-line px-3 py-2.5 text-xs text-cream transition-colors hover:border-amber-500/40 disabled:opacity-40"
          >
            Appliquer
          </button>
        </div>
      </div>

      <p className="flex items-start gap-1.5 text-[10px] leading-relaxed text-muted/60">
        <Film className="mt-0.5 h-3 w-3 shrink-0" />
        MP4 (H.264) ou WebM, 1280 × 720, 10 s suffisent, {maxSizeMB} Mo max. Lecture muette et
        en boucle, uniquement sur la diapositive affichée.
      </p>

      {error && (
        <p className="text-[11px] text-red-400" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
