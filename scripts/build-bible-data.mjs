/**
 * Convertit les 66 livres USFM (Louis Segond 1910, domaine public — BibleCorps
 * FRA-B-LSG1910-PD-UBS) en un JSON compact par livre sous public/bible-lsg/.
 *
 * Usage : placer les .p.sfm dans ../tmp/usfm_NN_CODE.sfm puis
 *         node scripts/build-bible-data.mjs
 * Sortie : public/bible-lsg/01.json … 66.json + src/lib/bibleIndex.ts
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TMP = join(ROOT, '..', 'tmp');
const OUT = join(ROOT, 'public', 'bible-lsg');

const BOOK_NAMES = [
  'Genèse', 'Exode', 'Lévitique', 'Nombres', 'Deutéronome', 'Josué', 'Juges',
  'Ruth', '1 Samuel', '2 Samuel', '1 Rois', '2 Rois', '1 Chroniques',
  '2 Chroniques', 'Esdras', 'Néhémie', 'Esther', 'Job', 'Psaumes',
  'Proverbes', 'Ecclésiaste', 'Cantique des Cantiques', 'Ésaïe', 'Jérémie',
  'Lamentations', 'Ézéchiel', 'Daniel', 'Osée', 'Joël', 'Amos', 'Abdias',
  'Jonas', 'Michée', 'Nahum', 'Habakuk', 'Sophonie', 'Aggée',
  'Zacharie', 'Malachie', 'Matthieu', 'Marc', 'Luc', 'Jean', 'Actes',
  'Romains', '1 Corinthiens', '2 Corinthiens', 'Galates', 'Éphésiens',
  'Philippiens', 'Colossiens', '1 Thessaloniciens', '2 Thessaloniciens',
  '1 Timothée', '2 Timothée', 'Tite', 'Philémon', 'Hébreux', 'Jacques',
  '1 Pierre', '2 Pierre', '1 Jean', '2 Jean', '3 Jean', 'Jude', 'Apocalypse',
];

function cleanVerse(raw) {
  let t = raw;
  // Notes de bas de page et renvois : bloc complet \x ... \x* / \f ... \f*
  let prev;
  do {
    prev = t;
    t = t.replace(/\\[xf]\s[^]*?\\[xf]\*/g, ' ');
  } while (t !== prev);
  // Note non fermée (garde-fou) : tronque jusqu'à la fin de la ligne
  t = t.replace(/\\[xf]\s[^]*$/g, ' ');
  // Marqueurs USFM restants (italique, gras, mots, etc.)
  t = t.replace(/\\[a-z]+\*?/g, ' ');
  // Espaces multiples + espaces avant ponctuation
  t = t.replace(/\s+/g, ' ').replace(/\s+([,.;:!?»])/g, '$1').replace(/«\s+/g, '«').trim();
  return t;
}

function parseBook(file) {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  const chapters = [];
  let currentChapter = null;
  let pendingVerse = null;

  const flush = () => {
    if (pendingVerse) {
      const [num, text] = pendingVerse;
      const txt = cleanVerse(text);
      if (txt) currentChapter[num] = txt;
      pendingVerse = null;
    }
  };

  for (const line of lines) {
    if (/^\\c\s+\d+/.test(line)) {
      flush();
      currentChapter = {};
      chapters.push(currentChapter);
      continue;
    }
    const vm = line.match(/^\\v\s+(\d+)\s+(.*)$/);
    if (vm) {
      flush();
      pendingVerse = [Number(vm[1]), vm[2]];
      continue;
    }
    // Titres de section et renvois : seules vraies bornes de verset.
    if (/^\\(s\d?|r|ie|ib|io\d?|imt\d?|ip|ms\d?)(\s|$)/.test(line)) {
      flush();
      continue;
    }
    // Marqueurs typographiques (\q, \p, \b…) : ne ferment JAMAIS un verset.
    // S'ils portent du texte (typique des Psaumes), il appartient au verset
    // en cours — même si un \b vide s'est intercalé entre les deux lignes.
    const pm = line.match(/^\\[a-z]+\d?\s+(.*)$/);
    if (pm) {
      if (pm[1] && pendingVerse) pendingVerse[1] += ' ' + pm[1];
      continue;
    }
    if (pendingVerse) pendingVerse[1] += ' ' + line;
  }
  flush();
  return chapters;
}

const files = readdirSync(TMP).filter((f) => /^usfm_\d+_[A-Z0-9]+\.sfm$/.test(f)).sort();
if (files.length !== 66) {
  console.error('Attendu 66 fichiers USFM, trouvé :', files.length);
  process.exit(1);
}

mkdirSync(OUT, { recursive: true });
const index = [];
let verseTotal = 0;

files.forEach((f, i) => {
  const chapters = parseBook(join(TMP, f));
  const counts = chapters.map((c) => Object.keys(c).length);
  verseTotal += counts.reduce((a, b) => a + b, 0);
  writeFileSync(join(OUT, `${String(i + 1).padStart(2, '0')}.json`), JSON.stringify(chapters));
  index.push({ n: i + 1, name: BOOK_NAMES[i], chapters: counts });
});

const indexTs = `/**
 * Index généré de la Bible Louis Segond 1910 (domaine public).
 * Les textes complets sont dans public/bible-lsg/NN.json, chargés à la demande
 * par src/lib/verseDay.ts (un livre à la fois, adapté aux connexions lentes).
 */
export interface BibleBookIndex {
  n: number;
  name: string;
  chapters: number[];
}

export const BIBLE_INDEX: BibleBookIndex[] = ${JSON.stringify(index, null, 1)};

export const BIBLE_TOTAL_VERSES = ${verseTotal};

export function findBook(name: string): BibleBookIndex | undefined {
  const key = name.trim().toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '');
  return BIBLE_INDEX.find((b) => {
    const n = b.name.toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '');
    return n === key;
  });
}
`;

writeFileSync(join(ROOT, 'src', 'lib', 'bibleIndex.ts'), indexTs);
console.log('OK —', files.length, 'livres,', verseTotal, 'versets, ->', OUT);
