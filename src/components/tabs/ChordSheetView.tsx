import { useMemo, useState } from 'react';
import {
  keyPrefersFlats,
  parseChordSheet,
  placeChords,
  transposeChordRow,
  transposeKey,
  type ChordSheetLine,
  type ChordSheetSource,
} from '../../domain/chordSheet';
import { useI18n } from '../../i18n/useI18n';
import { Button } from '../ui/Primitives';
import styles from './ChordSheetView.module.css';

const TEXT_SIZE_KEY = 'gt_chord_sheet_text_size';
const TEXT_SIZES = [0.8, 0.9, 1, 1.15, 1.3, 1.5] as const;
const DEFAULT_SIZE_INDEX = 2;

function loadSizeIndex(): number {
  try {
    const raw = Number(window.localStorage.getItem(TEXT_SIZE_KEY));
    return Number.isInteger(raw) && raw >= 0 && raw < TEXT_SIZES.length ? raw : DEFAULT_SIZE_INDEX;
  } catch {
    return DEFAULT_SIZE_INDEX;
  }
}

function saveSizeIndex(index: number): void {
  try {
    window.localStorage.setItem(TEXT_SIZE_KEY, String(index));
  } catch {
    // Private mode or quota: the size just isn't remembered.
  }
}

/** A chord row above the lyric, laid out by column in the monospace font. */
function renderChordRow(
  chords: readonly { col: number; name: string }[],
): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let at = 0;
  chords.forEach((chord, i) => {
    if (chord.col > at) out.push(' '.repeat(chord.col - at));
    out.push(
      <span key={i} className={styles.chord}>
        {chord.name}
      </span>,
    );
    at = chord.col + chord.name.length;
  });
  return out;
}

function SheetLine({
  line,
  transpose,
  preferFlats,
}: {
  line: ChordSheetLine;
  transpose: number;
  preferFlats: boolean | undefined;
}) {
  switch (line.kind) {
    case 'blank':
      return <div className={styles.blank} />;
    case 'tab':
      return <div className={styles.tab}>{line.text}</div>;
    case 'comment':
      return <div className={styles.comment}>{line.text}</div>;
    case 'chordRow':
      return (
        <div className={styles.text}>
          {transposeChordRow(line.text, line.chords, transpose, preferFlats).map((piece, i) =>
            piece.chord ? (
              <span key={i} className={styles.chord}>
                {piece.text}
              </span>
            ) : (
              piece.text
            ),
          )}
        </div>
      );
    case 'lyric': {
      const hasText = line.text.trim() !== '';
      return (
        <div className={styles.lyricLine}>
          {line.chords.length > 0 && (
            <div className={styles.chordRow}>
              {renderChordRow(placeChords(line.chords, transpose, preferFlats))}
            </div>
          )}
          {hasText && <div className={styles.text}>{line.text}</div>}
        </div>
      );
    }
  }
}

export interface ChordSheetViewProps {
  source: ChordSheetSource;
  onChangeTranspose: (semitones: number) => void;
}

/** Shows a chord sheet with chords over lyrics, and lets the player transpose it and resize the text. */
export function ChordSheetView({ source, onChangeTranspose }: ChordSheetViewProps) {
  const { t } = useI18n();
  const parsed = useMemo(() => parseChordSheet(source), [source]);
  const [sizeIndex, setSizeIndex] = useState(loadSizeIndex);
  const transpose = source.transpose ?? 0;
  const { meta, sections } = parsed;
  const shownKey = meta.key ? transposeKey(meta.key, transpose) : undefined;
  const preferFlats = transpose === 0 ? undefined : keyPrefersFlats(shownKey);
  const shownCapo = meta.capo;

  const setTranspose = (next: number) => {
    // ±12 gives the same chords, so wrap back to 0 rather than counting past an octave.
    onChangeTranspose(Math.abs(next) >= 12 ? 0 : next);
  };
  const setSize = (index: number) => {
    const clamped = Math.max(0, Math.min(TEXT_SIZES.length - 1, index));
    setSizeIndex(clamped);
    saveSizeIndex(clamped);
  };

  return (
    <div className={styles.wrap}>
      <div className={styles.toolbar}>
        <div className={styles.facts}>
          {shownKey && (
            <span className={styles.fact}>
              {t('chordSheet.key', { key: shownKey })}
              {transpose !== 0 && meta.key && (
                <span className={styles.factMuted}> {t('chordSheet.originalKey', { key: meta.key })}</span>
              )}
            </span>
          )}
          {shownCapo !== undefined && shownCapo > 0 && (
            <span className={styles.fact}>{t('chordSheet.capo', { fret: shownCapo })}</span>
          )}
          {meta.tuning && <span className={styles.fact}>{t('chordSheet.tuning', { tuning: meta.tuning })}</span>}
          {meta.tempo !== undefined && <span className={styles.fact}>{t('chordSheet.tempo', { bpm: meta.tempo })}</span>}
        </div>
        <div className={styles.controls}>
          <div className={styles.group} role="group" aria-label={t('chordSheet.transpose')}>
            <span className={styles.groupLabel}>{t('chordSheet.transpose')}</span>
            <Button
              variant="ghost"
              size="sm"
              icon="remove"
              aria-label={t('chordSheet.transposeDown')}
              onClick={() => setTranspose(transpose - 1)}
            />
            <span className={`${styles.groupValue} mono-tabular`} aria-live="polite">
              {transpose > 0 ? `+${transpose}` : transpose}
            </span>
            <Button
              variant="ghost"
              size="sm"
              icon="add"
              aria-label={t('chordSheet.transposeUp')}
              onClick={() => setTranspose(transpose + 1)}
            />
            {transpose !== 0 && (
              <Button variant="ghost" size="sm" onClick={() => onChangeTranspose(0)}>
                {t('chordSheet.reset')}
              </Button>
            )}
          </div>
          <div className={styles.group} role="group" aria-label={t('chordSheet.textSize')}>
            <Button
              variant="ghost"
              size="sm"
              icon="text_decrease"
              aria-label={t('chordSheet.smaller')}
              disabled={sizeIndex === 0}
              onClick={() => setSize(sizeIndex - 1)}
            />
            <Button
              variant="ghost"
              size="sm"
              icon="text_increase"
              aria-label={t('chordSheet.larger')}
              disabled={sizeIndex === TEXT_SIZES.length - 1}
              onClick={() => setSize(sizeIndex + 1)}
            />
          </div>
        </div>
      </div>

      <article className={styles.sheet} style={{ fontSize: `${TEXT_SIZES[sizeIndex] ?? 1}rem` }}>
        {sections.map((section, si) => (
          <section key={si} className={styles.section}>
            {section.label && <h3 className={styles.sectionLabel}>{section.label}</h3>}
            {section.lines.map((line, li) => (
              <SheetLine key={li} line={line} transpose={transpose} preferFlats={preferFlats} />
            ))}
          </section>
        ))}
      </article>
    </div>
  );
}
