import { describe, expect, it } from 'vitest';
import {
  detectChordSheetFormat,
  extractInlineChords,
  importChordSheetText,
  isChordName,
  keyPrefersFlats,
  parseChordSheet,
  placeChords,
  transposeChord,
  transposeChordRow,
  transposeKey,
} from './chordSheet';
import { addChordSheetsToLibrary } from './chordSheetImport';
import type { TabLibraryState } from './tabBuilder';

const ONSONG = `Whats Up
Artist: 4 Non Blondes
Key: A
Capo: 2
Album: Bigger, Better, Faster, More!

Intro:
| [G]G  | [Am]Am  | [C]C  | [G]G  |

      .  .      [G]                          [Am]
e|------------|-------------------------|
B|------------|-------------------------|
G|-/9-9--9--9-|-------------------------|
D|------------|-7-----------------7-7-\\-|
A|------------|-------------------------|
E|------------|-------------------------|

Verse 1:
[G]  Twenty-five years and my life is still
[Am]Trying to get up that great big hill
Of [C]hope for a desti[G]nation

Chorus:
And I said "[G]Heyeyeyeyey [Am]Heyeyey"
`;

const CHORDPRO = `{title: Amazing Grace}
{artist: Traditional}
{key: G}
{tempo: 90}

{start_of_verse}
A[G]mazing [G7]grace, how [C]sweet the [G]sound
{end_of_verse}
{c: Slowly}
{start_of_chorus: Refrain}
That [Em]saved a [D]wretch like [G]me
{end_of_chorus}
`;

describe('chord names', () => {
  it('recognizes chords and rejects words', () => {
    for (const chord of ['A', 'Am', 'F#m7b5', 'Cadd9', 'Dsus4', 'G/B', 'Bbmaj7', 'E7#9', 'C#dim', 'Aaug']) {
      expect(isChordName(chord), chord).toBe(true);
    }
    for (const word of ['And', 'Hey', 'Am I', 'x2', 'N.C.', 'Bridge', '']) {
      expect(isChordName(word), word).toBe(false);
    }
  });

  it('transposes the root and bass, keeping the quality', () => {
    expect(transposeChord('Am7', 2)).toBe('Bm7');
    expect(transposeChord('G/B', 2)).toBe('A/C#');
    expect(transposeChord('F#m7b5', 1)).toBe('Gm7b5');
    expect(transposeChord('Bb', 2)).toBe('C');
    expect(transposeChord('Eb', 1)).toBe('E');
    expect(transposeChord('Eb', -1)).toBe('D');
    expect(transposeChord('C', 1)).toBe('C#');
    expect(transposeChord('C', 1, true)).toBe('Db');
    expect(transposeChord('Ab', 13)).toBe('A');
    expect(transposeChord('N.C.', 3)).toBe('N.C.');
    expect(transposeChord('Am', 0)).toBe('Am');
  });

  it('spells transposed keys the conventional way', () => {
    expect(transposeKey('A', 1)).toBe('Bb');
    expect(transposeKey('G', -1)).toBe('F#');
    expect(transposeKey('C', 3)).toBe('Eb');
    expect(transposeKey('Em', 1)).toBe('Fm');
    expect(transposeKey('Am', 1)).toBe('Bbm');
    expect(transposeKey('Am', 4)).toBe('C#m');
    expect(keyPrefersFlats('Bb')).toBe(true);
    expect(keyPrefersFlats('F#')).toBe(false);
    expect(keyPrefersFlats(undefined)).toBeUndefined();
  });
});

describe('inline chords', () => {
  it('puts each chord at its column in the bracket-free text', () => {
    expect(extractInlineChords('Of [C]hope for a desti[G]nation')).toEqual({
      text: 'Of hope for a destination',
      chords: [
        { col: 3, name: 'C' },
        { col: 19, name: 'G' },
      ],
    });
  });

  it('keeps chord-only lines laid out over spaces', () => {
    const { text, chords } = extractInlineChords('[Em]      [C]   [D]');
    expect(text.trim()).toBe('');
    expect(chords).toEqual([
      { col: 0, name: 'Em' },
      { col: 6, name: 'C' },
      { col: 9, name: 'D' },
    ]);
  });

  it('moves a transposed chord right when the one before would run into it', () => {
    const placed = placeChords(
      [
        { col: 0, name: 'C' },
        { col: 2, name: 'G' },
      ],
      1,
    );
    expect(placed).toEqual([
      { col: 0, name: 'C#' },
      { col: 3, name: 'G#' },
    ]);
  });

  it('transposes text chord rows and takes up the slack in the spaces', () => {
    const pieces = transposeChordRow('Em   D   G', [
      { col: 0, name: 'Em' },
      { col: 5, name: 'D' },
      { col: 9, name: 'G' },
    ], 1);
    expect(pieces.map((p) => p.text).join('')).toBe('Fm   D#  G#');
    expect(pieces.filter((p) => p.chord).map((p) => p.text)).toEqual(['Fm', 'D#', 'G#']);
  });
});

describe('OnSong', () => {
  const sheet = parseChordSheet({ format: 'onsong', text: ONSONG });

  it('reads the header', () => {
    expect(sheet.meta).toMatchObject({ title: 'Whats Up', artist: '4 Non Blondes', key: 'A', capo: 2 });
  });

  it('keeps header lines it does not use, and splits sections at labels', () => {
    expect(sheet.sections.map((s) => s.label)).toEqual([null, 'Intro', 'Verse 1', 'Chorus']);
    expect(sheet.sections[0]?.lines).toEqual([
      { kind: 'lyric', text: 'Album: Bigger, Better, Faster, More!', chords: [] },
    ]);
  });

  it('shows tagged chord rows once, and keeps tab and lyrics apart', () => {
    const intro = sheet.sections[1]?.lines ?? [];
    expect(intro[0]).toMatchObject({ kind: 'chordRow', text: '| G  | Am  | C  | G  |' });
    expect(intro.filter((l) => l.kind === 'tab')).toHaveLength(6);
    const verse = sheet.sections[2]?.lines ?? [];
    expect(verse.every((l) => l.kind === 'lyric')).toBe(true);
    expect(verse[2]).toMatchObject({ text: 'Of hope for a destination' });
  });

  it('reads a bare second line as the artist', () => {
    const parsed = parseChordSheet({ format: 'onsong', text: 'Ophelia\nThe Band\n\n[C]Boarded up' });
    expect(parsed.meta).toMatchObject({ title: 'Ophelia', artist: 'The Band' });
  });

  it('turns ASCII tab into editable bars when importing', () => {
    const imported = importChordSheetText('4-non-blondes-whats-up.onsong', ONSONG);
    expect(imported.title).toBe('Whats Up');
    expect(imported.bars.length).toBeGreaterThan(0);
    expect(imported.chordSheet).toEqual({ format: 'onsong', text: ONSONG });
  });
});

describe('ChordPro', () => {
  it('is detected from its directives', () => {
    expect(detectChordSheetFormat(CHORDPRO)).toBe('chordpro');
    expect(detectChordSheetFormat(ONSONG)).toBe('onsong');
  });

  it('reads directives as metadata, sections and comments', () => {
    const sheet = parseChordSheet({ format: 'chordpro', text: CHORDPRO });
    expect(sheet.meta).toMatchObject({ title: 'Amazing Grace', artist: 'Traditional', key: 'G', tempo: 90 });
    expect(sheet.sections.map((s) => s.label)).toEqual(['Verse', 'Refrain']);
    expect(sheet.sections[0]?.lines.at(-1)).toEqual({ kind: 'comment', text: 'Slowly' });
    const imported = importChordSheetText('grace.cho', CHORDPRO);
    expect(imported.bpm).toBe(90);
    expect(imported.bars).toEqual([]);
  });
});

describe('adding chord sheets to the library', () => {
  const empty: TabLibraryState = { version: 1, folders: [], tabs: [] };

  it('adds each file once, even when imported again', () => {
    const files = [
      { name: 'grace.cho', text: CHORDPRO },
      { name: 'whats-up.onsong', text: ONSONG },
      { name: 'copy.onsong', text: ONSONG },
    ];
    const first = addChordSheetsToLibrary(empty, files, 'folder-songs');
    expect(first.imported.map((d) => d.title)).toEqual(['Whats Up', 'Amazing Grace']);
    expect(first.skipped).toEqual(['copy.onsong']);
    expect(first.library.tabs.every((d) => d.folderId === 'folder-songs' && d.chordSheet)).toBe(true);

    const again = addChordSheetsToLibrary(first.library, files, null);
    expect(again.imported).toEqual([]);
    expect(again.library).toBe(first.library);
  });
});
