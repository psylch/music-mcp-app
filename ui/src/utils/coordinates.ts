/**
 * Coordinate system for the Piano Roll.
 *
 * Transforms between musical coordinates (tick, noteNumber) and
 * pixel coordinates on the canvas.
 *
 * Musical space:
 *   X = time (ticks, left to right)
 *   Y = pitch (noteNumber, low at bottom, high at top)
 *
 * Pixel space:
 *   X = pixels from canvas left edge
 *   Y = pixels from canvas top edge (Y grows downward)
 */

export interface CoordinateConfig {
  ticksPerBeat: number;
  timeSignature: [number, number]; // [numerator, denominator]
  pixelsPerTick: number; // horizontal zoom
  noteHeight: number; // vertical zoom (pixels per semitone row)
  viewportOffset: { x: number; y: number }; // scroll position (positive = scrolled right/down)
}

// Piano Roll shows notes from MIDI 24 (C1) to MIDI 108 (C8)
export const NOTE_MIN = 24;
export const NOTE_MAX = 108;
export const NOTE_RANGE = NOTE_MAX - NOTE_MIN; // 84 semitones

// Piano key dimensions
export const PIANO_KEY_WIDTH = 40;

// Default config — viewport Y centered on C4 (MIDI 60)
// (NOTE_MAX - 60) * noteHeight - halfCanvas = (108-60)*14-140 = 532
export const DEFAULT_CONFIG: CoordinateConfig = {
  ticksPerBeat: 480,
  timeSignature: [4, 4],
  pixelsPerTick: 0.15, // ~72px per beat at 480 ticks/beat
  noteHeight: 14,
  viewportOffset: { x: 0, y: 532 },
};

/** Get ticks per bar based on time signature and ticksPerBeat. */
export function ticksPerBar(config: CoordinateConfig): number {
  const [numerator, denominator] = config.timeSignature;
  // ticks per whole note = ticksPerBeat * 4
  // ticks per bar = (ticks per whole note) * numerator / denominator
  return (config.ticksPerBeat * 4 * numerator) / denominator;
}

/** Get ticks per beat (already in config, but adjusted for time signature denominator). */
export function ticksPerBeatActual(config: CoordinateConfig): number {
  // For time signatures like 6/8, a "beat" is an eighth note
  // But for grid purposes, we use the denominator-implied beat
  return (config.ticksPerBeat * 4) / config.timeSignature[1];
}

// --- Tick <-> Pixel X ---

/** Convert a tick position to pixel X coordinate. */
export function tickToX(tick: number, config: CoordinateConfig): number {
  return tick * config.pixelsPerTick - config.viewportOffset.x + PIANO_KEY_WIDTH;
}

/** Convert pixel X to tick (raw, no snapping). */
export function xToTickRaw(x: number, config: CoordinateConfig): number {
  return (x - PIANO_KEY_WIDTH + config.viewportOffset.x) / config.pixelsPerTick;
}

/**
 * Convert pixel X to tick with snap-to-grid.
 * snapDivision: subdivisions per beat (1=beat, 2=eighth, 4=sixteenth, etc.)
 * Pass 0 or undefined for no snapping.
 */
export function xToTick(
  x: number,
  config: CoordinateConfig,
  snapDivision?: number,
): number {
  const rawTick = xToTickRaw(x, config);
  if (!snapDivision || snapDivision <= 0) return Math.max(0, rawTick);

  const snapTicks = config.ticksPerBeat / snapDivision;
  return Math.max(0, Math.round(rawTick / snapTicks) * snapTicks);
}

// --- NoteNumber <-> Pixel Y ---

/**
 * Convert MIDI noteNumber to pixel Y (top of the note row).
 * Higher notes are at the top (lower Y values).
 */
export function noteToY(noteNumber: number, config: CoordinateConfig): number {
  // NOTE_MAX at top (y=0), NOTE_MIN at bottom
  const row = NOTE_MAX - noteNumber;
  return row * config.noteHeight - config.viewportOffset.y;
}

/** Convert pixel Y to nearest MIDI noteNumber. */
export function yToNote(y: number, config: CoordinateConfig): number {
  const row = (y + config.viewportOffset.y) / config.noteHeight;
  const noteNumber = NOTE_MAX - Math.floor(row);
  return Math.max(NOTE_MIN, Math.min(NOTE_MAX, noteNumber));
}

// --- Grid Lines ---

/** Get bar line positions (in ticks) within a range. */
export function getBarLines(
  startTick: number,
  endTick: number,
  config: CoordinateConfig,
): number[] {
  const barTicks = ticksPerBar(config);
  const lines: number[] = [];
  const firstBar = Math.floor(startTick / barTicks);
  const lastBar = Math.ceil(endTick / barTicks);
  for (let bar = firstBar; bar <= lastBar; bar++) {
    const tick = bar * barTicks;
    if (tick >= startTick && tick <= endTick) {
      lines.push(tick);
    }
  }
  return lines;
}

/** Get beat line positions (in ticks) within a range. */
export function getBeatLines(
  startTick: number,
  endTick: number,
  config: CoordinateConfig,
): number[] {
  const beatTicks = ticksPerBeatActual(config);
  const lines: number[] = [];
  const firstBeat = Math.floor(startTick / beatTicks);
  const lastBeat = Math.ceil(endTick / beatTicks);
  for (let beat = firstBeat; beat <= lastBeat; beat++) {
    const tick = beat * beatTicks;
    if (tick >= startTick && tick <= endTick) {
      lines.push(tick);
    }
  }
  return lines;
}

/** Get subdivision line positions (in ticks) within a range. */
export function getSubdivisionLines(
  startTick: number,
  endTick: number,
  config: CoordinateConfig,
  subdivision: number, // subdivisions per beat
): number[] {
  const subTicks = config.ticksPerBeat / subdivision;
  const lines: number[] = [];
  const first = Math.floor(startTick / subTicks);
  const last = Math.ceil(endTick / subTicks);
  for (let i = first; i <= last; i++) {
    const tick = i * subTicks;
    if (tick >= startTick && tick <= endTick) {
      lines.push(tick);
    }
  }
  return lines;
}

// --- Viewport helpers ---

/** Get the visible tick range given canvas width. */
export function getVisibleTickRange(
  canvasWidth: number,
  config: CoordinateConfig,
): { startTick: number; endTick: number } {
  const startTick = config.viewportOffset.x / config.pixelsPerTick;
  const endTick = (config.viewportOffset.x + canvasWidth - PIANO_KEY_WIDTH) / config.pixelsPerTick;
  return { startTick: Math.max(0, startTick), endTick };
}

/** Get the visible note range given canvas height. */
export function getVisibleNoteRange(
  canvasHeight: number,
  config: CoordinateConfig,
): { lowNote: number; highNote: number } {
  const highNote = NOTE_MAX - Math.floor(config.viewportOffset.y / config.noteHeight);
  const lowNote = NOTE_MAX - Math.floor((config.viewportOffset.y + canvasHeight) / config.noteHeight);
  return {
    lowNote: Math.max(NOTE_MIN, lowNote),
    highNote: Math.min(NOTE_MAX, highNote),
  };
}

/** Total canvas height needed for all notes. */
export function totalNoteHeight(config: CoordinateConfig): number {
  return NOTE_RANGE * config.noteHeight;
}

/** Get bar number from tick (0-based). */
export function tickToBar(tick: number, config: CoordinateConfig): number {
  return Math.floor(tick / ticksPerBar(config));
}

/** Get beat number within bar from tick (0-based). */
export function tickToBeat(tick: number, config: CoordinateConfig): number {
  const barTicks = ticksPerBar(config);
  const beatTicks = ticksPerBeatActual(config);
  const posInBar = tick % barTicks;
  return Math.floor(posInBar / beatTicks);
}

// --- Note name utilities ---

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const WHITE_KEYS = new Set([0, 2, 4, 5, 7, 9, 11]); // C, D, E, F, G, A, B

/** Get note name from MIDI number (e.g. 60 -> "C4"). */
export function midiToNoteName(noteNumber: number): string {
  const octave = Math.floor(noteNumber / 12) - 1;
  const name = NOTE_NAMES[noteNumber % 12];
  return `${name}${octave}`;
}

/** Check if a MIDI note number is a white key. */
export function isWhiteKey(noteNumber: number): boolean {
  return WHITE_KEYS.has(noteNumber % 12);
}

/** Check if a MIDI note number is a C (octave label position). */
export function isC(noteNumber: number): boolean {
  return noteNumber % 12 === 0;
}
