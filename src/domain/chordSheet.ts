/**
 * Chord sheets (chords over lyrics) in OnSong or ChordPro format.
 *
 * The source text is stored as-is on the tab document and parsed when shown, so nothing in the
 * original chart is lost. Chords are inline brackets (`[Am]`); as in the source charts, a chord sits
 * above the column where its bracket appears in the lyric line, and the page is set in a monospace
 * font so chord rows written for monospace still line up.
 */
import { isLikelyTabLine, parseAsciiTabToBars, type TabBar } from './tabModel';
import type { GuitarTuningConfig } from './tuning';

export type ChordSheetFormat = 'onsong' | 'chordpro';

export interface ChordSheetSource {
  format: ChordSheetFormat;
  /** The original file text, unchanged. */
  text: string;
  /** Semitones to transpose chords by when shown (−11…11). */
  transpose?: number;
}

export interface ChordSheetMeta {
  title: string;
  artist: string;
  key?: string;
  capo?: number;
  tempo?: number;
  time?: string;
  tuning?: string;
}

export interface PositionedChord {
  /** Column in the lyric text, counted without the bracket tags. */
  col: number;
  name: string;
}

export type ChordSheetLine =
  | { kind: 'lyric'; text: string; chords: PositionedChord[] }
  /** A row of chords written as text, e.g. `| Em7 | Em7 |`: chords are shown in place. */
  | { kind: 'chordRow'; text: string; chords: PositionedChord[] }
  | { kind: 'tab'; text: string }
  | { kind: 'comment'; text: string }
  | { kind: 'blank' };

export interface ChordSheetSection {
  label: string | null;
  lines: ChordSheetLine[];
}

export interface ParsedChordSheet {
  meta: ChordSheetMeta;
  sections: ChordSheetSection[];
}

const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const NOTE_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const NOTE_INDEX: Record<string, number> = {
  C: 0, 'B#': 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, 'E#': 5, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11,
};
/** Keys conventionally written with flats (majors, then minors). */
const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']);

const CHORD_RE =
  /^([A-G])([#b♯♭]?)((?:maj|min|mi|m|M|dim|aug|sus|add|°|ø|\+|-)?(?:\d+|[#b+-]\d+|maj\d*|sus\d*|add\d+|dim\d*|aug|\(.*?\))*)(?:\/([A-G])([#b♯♭]?))?$/;
const BRACKET_RE = /\[([^\]\n]*)\]/g;
const SECTION_LABEL_RE = /^\s*([A-Za-z][A-Za-z0-9 #&'/().-]{0,40}?)\s*:\s*$/;
const META_LINE_RE = /^([A-Za-z][A-Za-z ]{0,24}):\s*(.*)$/;
const DIRECTIVE_RE = /^\s*\{\s*([A-Za-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/;

function normalizeAccidental(acc: string): string {
  if (acc === '♯') return '#';
  if (acc === '♭') return 'b';
  return acc;
}

/** True when `token` reads as a chord name such as `Am`, `F#m7b5`, `Cadd9` or `D/F#`. */
export function isChordName(token: string): boolean {
  return CHORD_RE.test(token.trim());
}

function transposeNote(letter: string, accidental: string, semitones: number, preferFlats: boolean): string {
  const index = NOTE_INDEX[letter + normalizeAccidental(accidental)];
  if (index === undefined) return letter + accidental;
  const next = (((index + semitones) % 12) + 12) % 12;
  return (preferFlats ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP)[next] ?? letter;
}

/**
 * Transposes a chord name by `semitones`. Names that aren't chords (e.g. `N.C.`, `x2`) come back
 * unchanged. With no `preferFlats`, the chord keeps its own accidental style.
 */
export function transposeChord(name: string, semitones: number, preferFlats?: boolean): string {
  const step = ((Math.round(semitones) % 12) + 12) % 12;
  if (step === 0) return name;
  const m = CHORD_RE.exec(name.trim());
  if (!m) return name;
  const [, root = '', rootAcc = '', quality = '', bass, bassAcc = ''] = m;
  const flats = preferFlats ?? (normalizeAccidental(rootAcc) === 'b' || normalizeAccidental(bassAcc) === 'b');
  const newRoot = transposeNote(root, rootAcc, step, flats);
  const newBass = bass ? `/${transposeNote(bass, bassAcc, step, flats)}` : '';
  return `${newRoot}${quality}${newBass}`;
}

/** The key after transposing, written with the accidentals that key conventionally uses. */
export function transposeKey(key: string, semitones: number): string {
  const m = /^([A-G])([#b♯♭]?)(m|min|minor)?$/i.exec(key.trim());
  if (!m) return transposeChord(key, semitones);
  const [, rawLetter = '', acc = '', minor] = m;
  const letter = rawLetter.toUpperCase();
  const suffix = minor ? 'm' : '';
  const asSharp = transposeNote(letter, acc, semitones, false) + suffix;
  const asFlat = transposeNote(letter, acc, semitones, true) + suffix;
  return FLAT_KEYS.has(asFlat) ? asFlat : asSharp;
}

/** Whether chords in a sheet transposed to `key` should be spelled with flats. */
export function keyPrefersFlats(key: string | undefined): boolean | undefined {
  if (!key) return undefined;
  const m = /^([A-G][#b♯♭]?)(m|min|minor)?$/i.exec(key.trim());
  if (!m) return undefined;
  const root = (m[1] ?? '').replace('♯', '#').replace('♭', 'b');
  return FLAT_KEYS.has(root + (m[2] ? 'm' : ''));
}

/** Splits a line with inline `[Chord]` tags into its plain text and the chords' columns in it. */
export function extractInlineChords(line: string): { text: string; chords: PositionedChord[] } {
  const chords: PositionedChord[] = [];
  let text = '';
  let last = 0;
  for (const match of line.matchAll(BRACKET_RE)) {
    const at = match.index ?? 0;
    text += line.slice(last, at);
    const name = (match[1] ?? '').trim();
    if (name) chords.push({ col: text.length, name });
    last = at + match[0].length;
  }
  text += line.slice(last);
  return { text, chords };
}

const ROW_FILLER_RE = /^(?:[|/().,:\-–~*]+|x\d+|\d+x|N\.?C\.?|%)$/i;

/**
 * A chord row written as text with each chord also tagged (`[Em]Em   [D]D`), as some converters
 * produce. Shown as the text alone so the chords aren't doubled.
 */
function asTaggedChordRow(text: string, chords: readonly PositionedChord[]): boolean {
  if (chords.length === 0) return false;
  const tagged = chords.every((c) => text.startsWith(c.name, c.col));
  if (!tagged) return false;
  return text
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => {
      const bare = token.replace(/^[(|]+|[)|,]+$/g, '');
      return bare === '' || isChordName(bare) || ROW_FILLER_RE.test(token);
    });
}

function classifyLine(raw: string): ChordSheetLine {
  const line = raw.replace(/\s+$/, '');
  if (line.trim() === '') return { kind: 'blank' };
  const { text, chords } = extractInlineChords(line);
  if (chords.length === 0 && isLikelyTabLine(line)) return { kind: 'tab', text: line };
  if (asTaggedChordRow(text, chords)) return { kind: 'chordRow', text, chords };
  return { kind: 'lyric', text, chords };
}

function parseNumber(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const n = Number.parseFloat(value.replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? n : undefined;
}

function parseCapo(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const roman: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12 };
  const fromRoman = roman[value.trim().toUpperCase()];
  if (fromRoman !== undefined) return fromRoman;
  const n = parseNumber(value);
  return n !== undefined && n >= 0 && n <= 12 ? Math.round(n) : undefined;
}

function applyMeta(meta: ChordSheetMeta, rawKey: string, value: string): boolean {
  const key = rawKey.trim().toLowerCase();
  const v = value.trim();
  switch (key) {
    case 'title':
    case 't':
      if (v) meta.title = v;
      return true;
    case 'artist':
    case 'by':
    case 'subtitle':
    case 'st':
      if (v && !meta.artist) meta.artist = v;
      return true;
    case 'key':
      if (v) meta.key = v;
      return true;
    case 'capo':
      meta.capo = parseCapo(v);
      return true;
    case 'tempo':
      meta.tempo = parseNumber(v);
      return true;
    case 'time':
      if (v) meta.time = v;
      return true;
    case 'tuning':
      if (v) meta.tuning = v;
      return true;
    default:
      return false;
  }
}

/** Headers the importer keeps as metadata; other `Name: value` header lines stay in the body. */
const ONSONG_META_KEYS = new Set(['artist', 'key', 'capo', 'tempo', 'time', 'tuning', 'title']);

function parseOnSong(text: string): ParsedChordSheet {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const meta: ChordSheetMeta = { title: '', artist: '' };
  let i = 0;
  while (i < lines.length && (lines[i] ?? '').trim() === '') i += 1;

  // Header: title on the first line, then `Name: value` lines (or a bare artist line) up to a blank.
  const firstLine = (lines[i] ?? '').trim();
  const firstMeta = META_LINE_RE.exec(firstLine);
  if (firstLine && !(firstMeta && ONSONG_META_KEYS.has((firstMeta[1] ?? '').toLowerCase()))) {
    meta.title = firstLine;
    i += 1;
  }
  const bodyHead: string[] = [];
  let headerLine = 0;
  for (; i < lines.length; i += 1) {
    const line = (lines[i] ?? '').trim();
    if (line === '') break;
    const m = META_LINE_RE.exec(line);
    if (m && ONSONG_META_KEYS.has((m[1] ?? '').toLowerCase()) && applyMeta(meta, m[1] ?? '', m[2] ?? '')) {
      headerLine += 1;
      continue;
    }
    if (headerLine === 0 && !meta.artist && !m && !line.includes('[') && !isLikelyTabLine(line)) {
      meta.artist = line;
      headerLine += 1;
      continue;
    }
    // Other header lines (album, URLs, notes) are kept and shown at the top of the sheet.
    headerLine += 1;
    bodyHead.push(lines[i] ?? '');
  }
  const body = [...bodyHead, ...lines.slice(i)];
  return { meta, sections: buildSections(body, false) };
}

function parseChordPro(text: string): ParsedChordSheet {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const meta: ChordSheetMeta = { title: '', artist: '' };
  const body: string[] = [];
  for (const line of lines) {
    const d = DIRECTIVE_RE.exec(line);
    if (d && applyMeta(meta, d[1] ?? '', d[2] ?? '')) continue;
    body.push(line);
  }
  return { meta, sections: buildSections(body, true) };
}

const CHORDPRO_SECTION_START: Record<string, string> = {
  soc: 'Chorus', start_of_chorus: 'Chorus',
  sov: 'Verse', start_of_verse: 'Verse',
  sob: 'Bridge', start_of_bridge: 'Bridge',
  sot: 'Tab', start_of_tab: 'Tab',
};
const CHORDPRO_COMMENT = new Set(['c', 'comment', 'ci', 'comment_italic', 'cb', 'comment_box', 'highlight']);

function buildSections(body: readonly string[], chordPro: boolean): ChordSheetSection[] {
  const sections: ChordSheetSection[] = [];
  let current: ChordSheetSection = { label: null, lines: [] };
  let inTab = false;
  const startSection = (label: string | null) => {
    if (current.label !== null || current.lines.some((l) => l.kind !== 'blank')) sections.push(current);
    current = { label, lines: [] };
  };

  for (const raw of body) {
    if (chordPro) {
      const d = DIRECTIVE_RE.exec(raw);
      if (d) {
        const name = (d[1] ?? '').toLowerCase();
        const value = (d[2] ?? '').trim();
        if (CHORDPRO_SECTION_START[name]) {
          startSection(value || CHORDPRO_SECTION_START[name] || null);
          inTab = name === 'sot' || name === 'start_of_tab';
        } else if (/^(eo[cvbt]|end_of_\w+)$/.test(name)) {
          inTab = false;
        } else if (CHORDPRO_COMMENT.has(name)) {
          current.lines.push({ kind: 'comment', text: value });
        }
        continue;
      }
      if (inTab) {
        current.lines.push(raw.trim() === '' ? { kind: 'blank' } : { kind: 'tab', text: raw.replace(/\s+$/, '') });
        continue;
      }
    }
    const label = SECTION_LABEL_RE.exec(raw);
    if (label && !raw.includes('[') && !raw.includes('|')) {
      startSection((label[1] ?? '').trim());
      continue;
    }
    current.lines.push(classifyLine(raw));
  }
  sections.push(current);

  // Drop leading/trailing blank lines inside each section, and empty unlabeled sections.
  return sections
    .map((s) => {
      const lines = [...s.lines];
      while (lines[0]?.kind === 'blank') lines.shift();
      while (lines[lines.length - 1]?.kind === 'blank') lines.pop();
      return { ...s, lines };
    })
    .filter((s) => s.label !== null || s.lines.length > 0);
}

/** Detects ChordPro by its `{directive}` lines; anything else is read as OnSong. */
export function detectChordSheetFormat(text: string): ChordSheetFormat {
  const directives = text.split(/\r?\n/).filter((line) => DIRECTIVE_RE.test(line)).length;
  return directives > 0 ? 'chordpro' : 'onsong';
}

export function parseChordSheet(source: Pick<ChordSheetSource, 'format' | 'text'>): ParsedChordSheet {
  return source.format === 'chordpro' ? parseChordPro(source.text) : parseOnSong(source.text);
}

export interface PlacedChord {
  col: number;
  name: string;
}

/**
 * Places chords for display. Each chord goes at its column unless the previous chord (after
 * transposing) would run into it, in which case it moves right to leave one space.
 */
export function placeChords(
  chords: readonly PositionedChord[],
  semitones: number,
  preferFlats?: boolean,
): PlacedChord[] {
  const placed: PlacedChord[] = [];
  let nextFree = 0;
  for (const chord of chords) {
    const name = transposeChord(chord.name, semitones, preferFlats);
    const col = Math.max(chord.col, nextFree);
    placed.push({ col, name });
    nextFree = col + name.length + 1;
  }
  return placed;
}

export interface ChordRowPiece {
  text: string;
  chord: boolean;
}

/**
 * Rebuilds a text chord row (`| Em7 | D |`) with its chords transposed, keeping following text in
 * its column where there is room.
 */
export function transposeChordRow(
  text: string,
  chords: readonly PositionedChord[],
  semitones: number,
  preferFlats?: boolean,
): ChordRowPiece[] {
  const pieces: ChordRowPiece[] = [];
  let out = 0; // output column
  let src = 0; // source column
  const pushText = (value: string) => {
    if (!value) return;
    pieces.push({ text: value, chord: false });
    out += value.length;
  };
  for (const chord of chords) {
    let gap = text.slice(src, chord.col);
    // A longer chord before this one pushed the output right: take the slack out of the spaces.
    const drift = out + gap.length - chord.col;
    if (drift > 0) gap = gap.replace(new RegExp(` {1,${drift}}(?= )`), '');
    pushText(gap);
    const name = transposeChord(chord.name, semitones, preferFlats);
    pieces.push({ text: name, chord: true });
    out += name.length;
    src = chord.col + chord.name.length;
  }
  pushText(text.slice(src));
  return pieces;
}

/** Title used when a chart has none: the file name without its extension and dashes. */
export function titleFromFileName(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
}

export const CHORD_SHEET_EXTENSIONS = ['.onsong', '.cho', '.chopro', '.chordpro', '.crd', '.pro'] as const;
export const CHORD_SHEET_FILE_ACCEPT = CHORD_SHEET_EXTENSIONS.join(',');

export function isChordSheetFileName(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return CHORD_SHEET_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function formatForFileName(name: string, text: string): ChordSheetFormat {
  return name.toLowerCase().endsWith('.onsong') ? 'onsong' : detectChordSheetFormat(text);
}

export interface ImportedChordSheet {
  title: string;
  artist: string;
  bpm: number;
  bars: TabBar[];
  chordSheet: ChordSheetSource;
}

/**
 * Reads one chart file into what a tab document needs. ASCII tab in the chart also becomes
 * editable bars, so riffs can be played back and edited in the tab editor.
 */
export function importChordSheetText(
  fileName: string,
  text: string,
  tuning?: GuitarTuningConfig,
): ImportedChordSheet {
  const format = formatForFileName(fileName, text);
  const { meta } = parseChordSheet({ format, text });
  let bars: TabBar[];
  try {
    bars = parseAsciiTabToBars(text, tuning);
  } catch {
    bars = [];
  }
  const tempo = meta.tempo && meta.tempo >= 30 && meta.tempo <= 300 ? Math.round(meta.tempo) : 120;
  return {
    title: meta.title || titleFromFileName(fileName),
    artist: meta.artist,
    bpm: tempo,
    bars,
    chordSheet: { format, text },
  };
}
