import { importChordSheetText } from './chordSheet';
import { createUid, type CustomTabDocument, type TabLibraryState } from './tabBuilder';
import { normalizeGuitarTuning, type GuitarTuningConfig } from './tuning';

export interface ChordSheetFile {
  name: string;
  text: string;
}

export interface ChordSheetImportResult {
  library: TabLibraryState;
  imported: CustomTabDocument[];
  /** Files whose exact text is already in the library. */
  skipped: string[];
}

/**
 * Adds chord sheet files to `folderId` as tab documents. A file whose text matches a chord sheet
 * already in the library is skipped, so importing the same folder twice adds nothing.
 */
export function addChordSheetsToLibrary(
  library: TabLibraryState,
  files: readonly ChordSheetFile[],
  folderId: string | null,
  tuning?: GuitarTuningConfig,
  now: Date = new Date(),
): ChordSheetImportResult {
  const known = new Set(
    library.tabs.flatMap((tab) => (tab.chordSheet ? [tab.chordSheet.text.trim()] : [])),
  );
  const normalizedTuning = normalizeGuitarTuning(tuning);
  const imported: CustomTabDocument[] = [];
  const skipped: string[] = [];
  const stamp = now.toISOString();

  for (const file of files) {
    const key = file.text.trim();
    if (!key || known.has(key)) {
      skipped.push(file.name);
      continue;
    }
    known.add(key);
    const sheet = importChordSheetText(file.name, file.text, normalizedTuning);
    imported.push({
      id: createUid('tabdoc'),
      title: sheet.title,
      artist: sheet.artist,
      folderId,
      bpm: sheet.bpm,
      tuning: normalizedTuning,
      bars: sheet.bars,
      sourceFileName: file.name,
      chordSheet: sheet.chordSheet,
      createdAt: stamp,
      updatedAt: stamp,
    });
  }

  if (imported.length === 0) return { library, imported, skipped };
  const sorted = [...imported].sort(
    (a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title),
  );
  return { library: { ...library, tabs: [...sorted, ...library.tabs] }, imported: sorted, skipped };
}
