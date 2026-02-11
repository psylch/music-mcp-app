/**
 * ABC Parser: converts ABC notation text -> Song object.
 *
 * Uses abcjs's parseOnly() to extract the parsed tune, then maps
 * the internal representation to our NoteEvent/Track/Song model.
 */

import abcjs from "abcjs";
import type { Song, Track, NoteEvent } from "../model/types";
import { createId } from "../utils/midiUtils";

/**
 * Parse ABC notation text into a Song object.
 * Lenient: returns a valid Song even if parsing partially fails.
 */
export function parseFromABC(abcText: string): Song {
  const song: Song = {
    title: "Untitled",
    tempo: 120,
    timeSignature: [4, 4],
    key: "C",
    ticksPerBeat: 480,
    tracks: [],
  };

  if (!abcText.trim()) return song;

  try {
    const parsed = abcjs.parseOnly(abcText);
    if (!parsed || (parsed as unknown[]).length === 0) return song;

    const tune = parsed[0];

    // Extract metadata from header
    if (tune.metaText?.title) {
      song.title = tune.metaText.title;
    }

    // Extract tempo from Q: field
    song.tempo = extractTempo(tune, abcText);

    // Extract time signature from M: field
    song.timeSignature = extractTimeSignature(tune, abcText);

    // Extract key from K: field
    song.key = extractKey(tune, abcText);

    // Parse voice definitions from the ABC header text
    const voiceDefs = parseVoiceDefinitions(abcText);

    // Extract notes from abcjs parsed lines
    const voiceNotes = extractNotesFromTune(tune, abcText, song);

    // Build tracks from voice definitions + extracted notes
    if (voiceDefs.length > 0) {
      for (const vd of voiceDefs) {
        const track: Track = {
          id: vd.id,
          name: vd.name || `Voice ${vd.id}`,
          instrument: vd.instrument || "Acoustic Grand Piano",
          program: vd.program,
          isDrum: vd.isDrum,
          muted: false,
          solo: false,
          notes: voiceNotes.get(vd.id) || [],
        };
        song.tracks.push(track);
      }
    } else if (voiceNotes.size > 0) {
      // No voice definitions but we found notes
      for (const [voiceId, notes] of voiceNotes) {
        const track: Track = {
          id: voiceId,
          name: `Voice ${voiceId}`,
          instrument: "Acoustic Grand Piano",
          program: 0,
          isDrum: false,
          muted: false,
          solo: false,
          notes,
        };
        song.tracks.push(track);
      }
    } else {
      // Fallback: single default track with all notes from the tune
      const allNotes = extractAllNotes(tune, song);
      if (allNotes.length > 0) {
        song.tracks.push({
          id: "1",
          name: "Track 1",
          instrument: "Acoustic Grand Piano",
          program: 0,
          isDrum: false,
          muted: false,
          solo: false,
          notes: allNotes,
        });
      }
    }
  } catch {
    // Lenient: return what we have so far
  }

  return song;
}

/** Voice definition extracted from ABC header. */
interface VoiceDefinition {
  id: string;
  name: string;
  instrument: string;
  program: number;
  isDrum: boolean;
}

/** Parse V: voice definitions from ABC text. */
function parseVoiceDefinitions(abcText: string): VoiceDefinition[] {
  const defs: VoiceDefinition[] = [];
  const lines = abcText.split("\n");

  for (const line of lines) {
    const trimmed = line.trim();
    // Match V: lines that are header definitions (not inline [V:N])
    const match = trimmed.match(/^V:\s*(\S+)\s*(.*)/);
    if (!match) continue;

    const id = match[1];
    const rest = match[2];

    // Skip if this is a duplicate
    if (defs.some((d) => d.id === id)) continue;

    let name = "";
    let program = 0;
    let isDrum = false;
    let instrument = "Acoustic Grand Piano";

    // Parse name="..."
    const nameMatch = rest.match(/name\s*=\s*"([^"]+)"/);
    if (nameMatch) name = nameMatch[1];

    // Parse program=N
    const progMatch = rest.match(/program\s*=\s*(\d+)/);
    if (progMatch) {
      program = parseInt(progMatch[1], 10);
      instrument = programToInstrumentName(program);
    }

    // Parse perc=true
    if (/perc\s*=\s*true/i.test(rest)) {
      isDrum = true;
      instrument = "Drums";
    }

    defs.push({ id, name: name || `Voice ${id}`, instrument, program, isDrum });
  }

  return defs;
}

/** Map GM program number to instrument name. */
function programToInstrumentName(program: number): string {
  const names: Record<number, string> = {
    0: "Acoustic Grand Piano",
    4: "Electric Piano",
    24: "Acoustic Guitar (nylon)",
    25: "Acoustic Guitar (steel)",
    27: "Electric Guitar (clean)",
    29: "Electric Guitar (muted)",
    30: "Overdriven Guitar",
    32: "Acoustic Bass",
    33: "Electric Bass (finger)",
    34: "Electric Bass (pick)",
    40: "Violin",
    42: "Cello",
    46: "Orchestral Harp",
    48: "String Ensemble 1",
    56: "Trumpet",
    57: "Trombone",
    64: "Soprano Sax",
    65: "Alto Sax",
    66: "Tenor Sax",
    73: "Flute",
    80: "Synth Lead (square)",
    81: "Synth Lead (sawtooth)",
    88: "Synth Pad (new age)",
  };
  return names[program] || `Program ${program}`;
}

/**
 * Extract notes per voice from the abcjs parsed tune.
 * Returns a Map of voiceId -> NoteEvent[].
 */
function extractNotesFromTune(
  tune: abcjs.TuneObject,
  abcText: string,
  song: Song,
): Map<string, NoteEvent[]> {
  const voiceNotes = new Map<string, NoteEvent[]>();

  // Parse the base unit length (L: field)
  const unitLength = extractUnitLength(abcText);

  // We need to walk the ABC text ourselves to handle [V:N] voice markers
  // because abcjs flattens voices in a way that's hard to map back.
  const lines = abcText.split("\n");
  let currentVoice = "1";
  let currentTick = 0;
  const voiceTicks = new Map<string, number>();

  for (const line of lines) {
    const trimmed = line.trim();

    // Skip header lines (except inline voice markers)
    if (/^[A-Za-z]:/.test(trimmed) && !/^\[V:/.test(trimmed)) continue;
    if (trimmed.startsWith("%")) continue;
    if (!trimmed) continue;

    // Check for inline voice marker [V:N]
    let workLine = trimmed;
    const voiceMatch = workLine.match(/^\[V:\s*(\S+?)\]\s*/);
    if (voiceMatch) {
      currentVoice = voiceMatch[1];
      workLine = workLine.slice(voiceMatch[0].length);
      // Reset or resume tick position for this voice
      if (!voiceTicks.has(currentVoice)) {
        voiceTicks.set(currentVoice, 0);
      }
      currentTick = voiceTicks.get(currentVoice)!;
    }

    if (!voiceNotes.has(currentVoice)) {
      voiceNotes.set(currentVoice, []);
    }

    // Parse notes from this line
    const notes = voiceNotes.get(currentVoice)!;
    currentTick = parseNoteLine(workLine, notes, currentTick, unitLength, song);
    voiceTicks.set(currentVoice, currentTick);
  }

  return voiceNotes;
}

/**
 * Parse a single line of ABC note content into NoteEvents.
 * Returns the new tick position after parsing.
 */
function parseNoteLine(
  line: string,
  notes: NoteEvent[],
  startTick: number,
  unitLength: number,
  song: Song,
): number {
  let tick = startTick;
  let i = 0;

  while (i < line.length) {
    const ch = line[i];

    // Skip whitespace
    if (ch === " " || ch === "\t") {
      i++;
      continue;
    }

    // Bar line
    if (ch === "|") {
      i++;
      // Skip |: :| || [| |] etc
      while (i < line.length && (line[i] === ":" || line[i] === "|" || line[i] === "[" || line[i] === "]")) i++;
      continue;
    }

    // Skip decorations like !ff!, !pp!
    if (ch === "!") {
      const end = line.indexOf("!", i + 1);
      i = end >= 0 ? end + 1 : i + 1;
      continue;
    }

    // Skip text annotations "..."
    if (ch === '"') {
      const end = line.indexOf('"', i + 1);
      i = end >= 0 ? end + 1 : i + 1;
      continue;
    }

    // Chord: [CEG]
    if (ch === "[" && i + 1 < line.length && line[i + 1] !== "V") {
      i++; // skip [
      const chordNotes: { noteNumber: number }[] = [];
      while (i < line.length && line[i] !== "]") {
        const noteResult = parseAbcNote(line, i);
        if (noteResult) {
          chordNotes.push({ noteNumber: noteResult.noteNumber });
          i = noteResult.nextIndex;
        } else {
          i++;
        }
      }
      if (i < line.length) i++; // skip ]

      // Parse duration after the chord
      const durResult = parseDuration(line, i, unitLength, song.ticksPerBeat);
      const duration = durResult.ticks;
      i = durResult.nextIndex;

      for (const cn of chordNotes) {
        notes.push({
          id: createId(),
          noteNumber: cn.noteNumber,
          tick,
          duration,
          velocity: 80,
        });
      }
      tick += duration;
      continue;
    }

    // Rest: z or Z
    if (ch === "z" || ch === "Z") {
      i++;
      const durResult = parseDuration(line, i, unitLength, song.ticksPerBeat);
      tick += durResult.ticks;
      i = durResult.nextIndex;
      continue;
    }

    // Note
    const noteResult = parseAbcNote(line, i);
    if (noteResult) {
      i = noteResult.nextIndex;
      const durResult = parseDuration(line, i, unitLength, song.ticksPerBeat);
      const duration = durResult.ticks;
      i = durResult.nextIndex;

      notes.push({
        id: createId(),
        noteNumber: noteResult.noteNumber,
        tick,
        duration,
        velocity: 80,
      });
      tick += duration;
      continue;
    }

    // Skip any unrecognized character
    i++;
  }

  return tick;
}

/** Parse result from an ABC note pitch. */
interface AbcNoteResult {
  noteNumber: number;
  nextIndex: number;
}

/**
 * Parse an ABC note (pitch only, no duration) starting at index i.
 * Returns null if no note found at position.
 */
function parseAbcNote(line: string, i: number): AbcNoteResult | null {
  let pos = i;
  let semitoneOffset = 0;

  // Parse accidentals
  while (pos < line.length) {
    if (line[pos] === "^") {
      semitoneOffset++;
      pos++;
    } else if (line[pos] === "_") {
      semitoneOffset--;
      pos++;
    } else if (line[pos] === "=") {
      semitoneOffset = 0;
      pos++;
    } else {
      break;
    }
  }

  if (pos >= line.length) return null;

  const letter = line[pos];

  // Check if this is a valid note letter
  const basePitches: Record<string, number> = {
    C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11,
    c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11,
  };

  const base = basePitches[letter];
  if (base === undefined) return null;

  pos++;
  let octave = letter >= "a" && letter <= "g" ? 5 : 4;

  // Octave modifiers
  while (pos < line.length) {
    if (line[pos] === "'") {
      octave++;
      pos++;
    } else if (line[pos] === ",") {
      octave--;
      pos++;
    } else {
      break;
    }
  }

  const noteNumber = (octave + 1) * 12 + base + semitoneOffset;
  return { noteNumber, nextIndex: pos };
}

/** Duration parsing result. */
interface DurationResult {
  ticks: number;
  nextIndex: number;
}

/**
 * Parse ABC duration notation at position i.
 * Examples: 2 (double), /2 (half), 3/2 (1.5x), empty (1x unit)
 */
function parseDuration(
  line: string,
  i: number,
  unitLength: number,
  ticksPerBeat: number,
): DurationResult {
  let pos = i;
  let numerator = 1;
  let denominator = 1;

  // Parse numerator digits
  let numStr = "";
  while (pos < line.length && line[pos] >= "0" && line[pos] <= "9") {
    numStr += line[pos];
    pos++;
  }
  if (numStr) {
    numerator = parseInt(numStr, 10);
  }

  // Parse /denominator
  if (pos < line.length && line[pos] === "/") {
    pos++;
    let denStr = "";
    while (pos < line.length && line[pos] >= "0" && line[pos] <= "9") {
      denStr += line[pos];
      pos++;
    }
    denominator = denStr ? parseInt(denStr, 10) : 2;
  }

  // Handle dotted notes
  let dots = 0;
  while (pos < line.length && line[pos] === ".") {
    // Wait - in ABC, dots outside of rhythm are different. Actually
    // dotted rhythms in ABC can use > and < symbols. A trailing dot
    // is not standard ABC for dotted notes in most parsers. Let's skip for now.
    break;
  }

  // Calculate ticks
  // unitLength is a fraction (e.g. 1/16 = 0.0625)
  // One beat = ticksPerBeat ticks
  // unitLength in beats = unitLength * 4 (since 1/4 note = 1 beat)
  const unitBeats = unitLength * 4;
  let durationBeats = unitBeats * (numerator / denominator);

  // Apply dots
  if (dots > 0) {
    let add = durationBeats / 2;
    for (let d = 0; d < dots; d++) {
      durationBeats += add;
      add /= 2;
    }
  }

  const ticks = Math.round(durationBeats * ticksPerBeat);
  return { ticks: Math.max(ticks, 1), nextIndex: pos };
}

/** Extract all notes from tune without voice separation (fallback). */
function extractAllNotes(tune: abcjs.TuneObject, song: Song): NoteEvent[] {
  const notes: NoteEvent[] = [];
  const unitLength = 1 / 8; // default L:1/8
  let tick = 0;

  if (!tune.lines) return notes;

  for (const line of tune.lines) {
    if (!line.staff) continue;
    for (const staff of line.staff) {
      if (!staff.voices) continue;
      for (const voice of staff.voices) {
        for (const elem of voice) {
          if (elem.el_type === "note" && elem.pitches) {
            const dur = (elem.duration ?? unitLength) * 4 * song.ticksPerBeat;
            for (const pitch of elem.pitches) {
              // abcjs pitch: {pitch: number, ...} where pitch is relative to key
              // pitch 0 = middle C (C4), each +1 = one diatonic step up
              const noteNumber = abcjsPitchToMidi(pitch.pitch, pitch.accidental);
              notes.push({
                id: createId(),
                noteNumber,
                tick,
                duration: Math.round(dur),
                velocity: 80,
              });
            }
            tick += Math.round(dur);
          } else if (elem.el_type === "note" && elem.rest) {
            const dur = (elem.duration ?? unitLength) * 4 * song.ticksPerBeat;
            tick += Math.round(dur);
          }
        }
      }
    }
  }

  return notes;
}

/**
 * Convert abcjs internal pitch representation to MIDI note number.
 * abcjs pitch: 0 = C4, 1 = D4, 2 = E4, etc. (diatonic steps from C4)
 */
function abcjsPitchToMidi(
  pitch: number,
  accidental?: string,
): number {
  // Diatonic scale semitone offsets from C: C=0, D=2, E=4, F=5, G=7, A=9, B=11
  const diatonic = [0, 2, 4, 5, 7, 9, 11];

  // pitch 0 = C4 (MIDI 60)
  const octaveOffset = Math.floor(pitch / 7);
  let stepInOctave = ((pitch % 7) + 7) % 7;
  let midi = 60 + octaveOffset * 12 + diatonic[stepInOctave];

  if (accidental === "sharp") midi += 1;
  else if (accidental === "flat") midi -= 1;
  else if (accidental === "dblsharp") midi += 2;
  else if (accidental === "dblflat") midi -= 2;

  return Math.max(0, Math.min(127, midi));
}

/** Extract tempo (BPM) from the tune or ABC text. */
function extractTempo(tune: abcjs.TuneObject, abcText: string): number {
  // Try abcjs metaText
  if (tune.metaText?.tempo) {
    const tempoMeta = tune.metaText.tempo as unknown;
    if (typeof tempoMeta === "object" && tempoMeta !== null) {
      const t = tempoMeta as { bpm?: number };
      if (t.bpm) return t.bpm;
    }
  }

  // Fallback: parse Q: line manually
  const match = abcText.match(/^Q:\s*\d+\/\d+\s*=\s*(\d+)/m);
  if (match) return parseInt(match[1], 10);

  const simpleMatch = abcText.match(/^Q:\s*(\d+)/m);
  if (simpleMatch) return parseInt(simpleMatch[1], 10);

  return 120;
}

/** Extract time signature from the tune or ABC text. */
function extractTimeSignature(
  _tune: abcjs.TuneObject,
  abcText: string,
): [number, number] {
  const match = abcText.match(/^M:\s*(\d+)\/(\d+)/m);
  if (match) {
    return [parseInt(match[1], 10), parseInt(match[2], 10)];
  }
  return [4, 4];
}

/** Extract key from the tune or ABC text. */
function extractKey(_tune: abcjs.TuneObject, abcText: string): string {
  const match = abcText.match(/^K:\s*(\S+)/m);
  if (match) return match[1];
  return "C";
}

/** Extract unit length (L: field). Returns fraction, e.g. 1/16 -> 0.0625. */
function extractUnitLength(abcText: string): number {
  const match = abcText.match(/^L:\s*(\d+)\/(\d+)/m);
  if (match) {
    return parseInt(match[1], 10) / parseInt(match[2], 10);
  }
  return 1 / 8; // default L:1/8
}
