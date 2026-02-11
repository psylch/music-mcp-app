/**
 * ABC Serializer: converts Song object -> ABC notation text.
 *
 * Outputs standard ABC with V: voice markers for multi-track.
 * Uses L:1/16 as the base unit for precise duration encoding.
 */

import type { Song, Track, NoteEvent } from "../model/types";
import { noteToABC } from "../utils/midiUtils";

/**
 * Serialize a Song object to ABC notation text.
 */
export function serializeToABC(song: Song): string {
  const lines: string[] = [];

  // Header
  lines.push("X:1");
  lines.push(`T:${song.title}`);
  lines.push(`M:${song.timeSignature[0]}/${song.timeSignature[1]}`);
  lines.push("L:1/16");
  lines.push(`Q:1/4=${song.tempo}`);
  lines.push(`K:${song.key}`);

  // Voice definitions
  for (const track of song.tracks) {
    const attrs = track.isDrum
      ? "perc=true"
      : `program=${track.program}`;
    lines.push(`V:${track.id} name="${track.name}" ${attrs}`);
  }

  // Separator
  lines.push("%");

  // Voice content (bar by bar)
  for (const track of song.tracks) {
    const barContent = serializeTrack(track, song);
    lines.push(`[V:${track.id}] ${barContent}`);
  }

  return lines.join("\n");
}

/**
 * Serialize a single track's notes to ABC bar content.
 */
function serializeTrack(track: Track, song: Song): string {
  if (track.notes.length === 0) return "z16 |";

  // Sort notes by tick
  const sortedNotes = [...track.notes].sort((a, b) => a.tick - b.tick);

  // Calculate ticks per bar
  const ticksPerBar =
    (song.timeSignature[0] / song.timeSignature[1]) * 4 * song.ticksPerBeat;

  // Group notes by bar
  const bars: NoteEvent[][] = [];
  let maxTick = 0;
  for (const note of sortedNotes) {
    const endTick = note.tick + note.duration;
    if (endTick > maxTick) maxTick = endTick;
  }

  const numBars = Math.max(1, Math.ceil(maxTick / ticksPerBar));

  for (let barIdx = 0; barIdx < numBars; barIdx++) {
    const barStart = barIdx * ticksPerBar;
    const barEnd = barStart + ticksPerBar;
    const barNotes = sortedNotes.filter(
      (n) => n.tick >= barStart && n.tick < barEnd,
    );
    bars.push(barNotes);
  }

  // Convert each bar to ABC
  const barStrings: string[] = [];
  for (let barIdx = 0; barIdx < bars.length; barIdx++) {
    const barStart = barIdx * ticksPerBar;
    barStrings.push(barToABC(bars[barIdx], barStart, ticksPerBar, song));
  }

  return barStrings.join(" | ") + " |";
}

/**
 * Convert a bar's worth of notes to ABC notation.
 */
function barToABC(
  notes: NoteEvent[],
  barStartTick: number,
  ticksPerBar: number,
  song: Song,
): string {
  if (notes.length === 0) {
    // Full bar rest
    const restDur = ticksToDuration(ticksPerBar, song.ticksPerBeat);
    return `z${restDur}`;
  }

  // Sort notes by tick position
  const sorted = [...notes].sort((a, b) => a.tick - b.tick);

  const parts: string[] = [];
  let currentTick = barStartTick;

  // Group notes that start at the same tick (chords)
  let i = 0;
  while (i < sorted.length) {
    const note = sorted[i];
    const noteTick = note.tick;

    // Insert rest if there's a gap
    if (noteTick > currentTick) {
      const gap = noteTick - currentTick;
      const restDur = ticksToDuration(gap, song.ticksPerBeat);
      parts.push(`z${restDur}`);
    }

    // Collect all notes at the same tick
    const chordNotes: NoteEvent[] = [note];
    let j = i + 1;
    while (j < sorted.length && sorted[j].tick === noteTick) {
      chordNotes.push(sorted[j]);
      j++;
    }

    // Use the shortest duration among chord notes for the chord duration
    const chordDuration = Math.min(...chordNotes.map((n) => n.duration));
    const durStr = ticksToDuration(chordDuration, song.ticksPerBeat);

    if (chordNotes.length === 1) {
      // Single note
      const abcPitch = noteToABC(chordNotes[0].noteNumber);
      parts.push(`${abcPitch}${durStr}`);
    } else {
      // Chord
      const pitches = chordNotes.map((n) => noteToABC(n.noteNumber)).join("");
      parts.push(`[${pitches}]${durStr}`);
    }

    currentTick = noteTick + chordDuration;
    i = j;
  }

  // Fill remaining bar with rest
  const barEndTick = barStartTick + ticksPerBar;
  if (currentTick < barEndTick) {
    const gap = barEndTick - currentTick;
    const restDur = ticksToDuration(gap, song.ticksPerBeat);
    parts.push(`z${restDur}`);
  }

  return parts.join("");
}

/**
 * Convert a tick duration to an ABC duration string.
 * With L:1/16, the base unit is a sixteenth note.
 * So duration N means N sixteenth notes.
 *
 * ticksPerBeat = ticks for a quarter note (1 beat in ABC when L:1/4)
 * With L:1/16, one unit = ticksPerBeat / 4
 */
function ticksToDuration(ticks: number, ticksPerBeat: number): string {
  const unitTicks = ticksPerBeat / 4; // ticks per sixteenth note
  const units = ticks / unitTicks;

  if (units <= 0) return "";

  // Round to nearest reasonable fraction
  const rounded = Math.round(units * 4) / 4; // quantize to 64th note precision

  if (rounded === 1) return ""; // default duration (no suffix needed in ABC)

  // Check if it's a simple integer
  if (Number.isInteger(rounded) && rounded > 0) {
    return String(rounded);
  }

  // Express as fraction
  const num = Math.round(rounded * 4);
  const den = 4;
  const g = gcd(num, den);
  const simplifiedNum = num / g;
  const simplifiedDen = den / g;

  if (simplifiedDen === 1) {
    return simplifiedNum === 1 ? "" : String(simplifiedNum);
  }

  if (simplifiedNum === 1) {
    return `/${simplifiedDen}`;
  }

  return `${simplifiedNum}/${simplifiedDen}`;
}

/** Greatest common divisor. */
function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) {
    [a, b] = [b, a % b];
  }
  return a;
}
