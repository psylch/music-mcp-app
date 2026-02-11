/**
 * MIDI <-> note name conversion utilities.
 */

const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
] as const;

const FLAT_NAMES: Record<string, string> = {
  "C#": "Db",
  "D#": "Eb",
  "F#": "Gb",
  "G#": "Ab",
  "A#": "Bb",
};

/**
 * Convert MIDI note number to human-readable name.
 * E.g. 60 -> "C4", 69 -> "A4"
 */
export function noteNumberToName(n: number): string {
  const octave = Math.floor(n / 12) - 1;
  const pitch = NOTE_NAMES[n % 12];
  return `${pitch}${octave}`;
}

/**
 * Convert note name to MIDI number.
 * E.g. "C4" -> 60, "A#3" -> 58, "Bb3" -> 58
 */
export function nameToNoteNumber(name: string): number {
  const match = name.match(/^([A-Ga-g])([#b]?)(-?\d+)$/);
  if (!match) return 60; // fallback to middle C

  let pitchName = match[1].toUpperCase();
  const accidental = match[2];
  const octave = parseInt(match[3], 10);

  // Find base pitch index
  let idx = NOTE_NAMES.indexOf(pitchName as (typeof NOTE_NAMES)[number]);
  if (idx === -1) return 60;

  if (accidental === "#") {
    idx = (idx + 1) % 12;
  } else if (accidental === "b") {
    idx = (idx + 11) % 12;
  }

  return (octave + 1) * 12 + idx;
}

/**
 * ABC pitch class names using sharps (^) for accidentals.
 * Index maps to noteNumber % 12.
 */
const ABC_PITCH_CLASSES = [
  "C",
  "^C",
  "D",
  "^D",
  "E",
  "F",
  "^F",
  "G",
  "^G",
  "A",
  "^A",
  "B",
];

/**
 * Convert MIDI note number to ABC pitch notation.
 *
 * ABC octave rules:
 * - MIDI 48-59 (C3-B3): C, D, ... B  (uppercase, no modifier — "middle" in ABC standard)
 *   Actually in ABC standard, C (uppercase no comma) = C4 (MIDI 60).
 *   Let's follow the standard ABC convention:
 *
 * - MIDI 60-71 (C4-B4): C D E F G A B  (uppercase, no modifier)
 * - MIDI 72-83 (C5-B5): c d e f g a b  (lowercase)
 * - MIDI 84-95 (C6-B6): c' d' e' ... (lowercase + apostrophes)
 * - MIDI 48-59 (C3-B3): C, D, E, ...  (uppercase + comma)
 * - MIDI 36-47 (C2-B2): C,, D,, ...   (uppercase + double comma)
 */
export function noteToABC(noteNumber: number): string {
  const pitchClass = ABC_PITCH_CLASSES[noteNumber % 12];
  const midiOctave = Math.floor(noteNumber / 12) - 1; // MIDI octave: C4=60 => octave 4

  if (midiOctave >= 5) {
    // c (lowercase) and above
    const lowered = pitchClass.replace(/([A-G])/, (m) => m.toLowerCase());
    const primes = midiOctave - 5;
    return lowered + "'".repeat(primes);
  } else if (midiOctave === 4) {
    // C-B uppercase, no modifier
    return pitchClass;
  } else {
    // Below C4: uppercase + commas
    const commas = 4 - midiOctave;
    return pitchClass + ",".repeat(commas);
  }
}

/**
 * Parse an ABC pitch string to a MIDI note number.
 *
 * Handles: ^C (sharp), _C (flat), C (natural), c (octave up),
 * C, (octave down), c' (octave up from lowercase).
 */
export function abcToNoteNumber(abc: string): number {
  let s = abc.trim();
  let semitoneOffset = 0;

  // Parse accidentals at the start
  while (s.startsWith("^") || s.startsWith("_") || s.startsWith("=")) {
    if (s.startsWith("^")) {
      semitoneOffset++;
      s = s.slice(1);
    } else if (s.startsWith("_")) {
      semitoneOffset--;
      s = s.slice(1);
    } else {
      // = means natural, reset offset
      semitoneOffset = 0;
      s = s.slice(1);
    }
  }

  if (s.length === 0) return 60;

  const letter = s[0];
  s = s.slice(1);

  // Base pitch class (C=0, D=2, E=4, F=5, G=7, A=9, B=11)
  const basePitches: Record<string, number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
    c: 0,
    d: 2,
    e: 4,
    f: 5,
    g: 7,
    a: 9,
    b: 11,
  };

  const base = basePitches[letter];
  if (base === undefined) return 60;

  // Determine base octave: uppercase = octave 4 (C4), lowercase = octave 5 (c=C5)
  let octave = letter >= "a" && letter <= "g" ? 5 : 4;

  // Parse octave modifiers
  while (s.length > 0) {
    if (s[0] === "'") {
      octave++;
      s = s.slice(1);
    } else if (s[0] === ",") {
      octave--;
      s = s.slice(1);
    } else {
      break;
    }
  }

  return (octave + 1) * 12 + base + semitoneOffset;
}

/**
 * Convert ticks to seconds.
 */
export function ticksToSeconds(
  ticks: number,
  tempo: number,
  ticksPerBeat: number,
): number {
  if (tempo <= 0 || ticksPerBeat <= 0) return 0;
  const secondsPerBeat = 60 / tempo;
  return (ticks / ticksPerBeat) * secondsPerBeat;
}

/**
 * Convert seconds to ticks.
 */
export function secondsToTicks(
  seconds: number,
  tempo: number,
  ticksPerBeat: number,
): number {
  if (tempo <= 0 || ticksPerBeat <= 0) return 0;
  const beatsPerSecond = tempo / 60;
  return Math.round(seconds * beatsPerSecond * ticksPerBeat);
}

let _idCounter = 0;

/**
 * Generate a simple unique ID.
 */
export function createId(): string {
  return `n${Date.now().toString(36)}_${(++_idCounter).toString(36)}`;
}

/**
 * GM (General MIDI) drum map: note number -> drum name.
 */
export const GM_DRUM_MAP: Record<number, string> = {
  35: "Acoustic Bass Drum",
  36: "Bass Drum 1",
  37: "Side Stick",
  38: "Acoustic Snare",
  39: "Hand Clap",
  40: "Electric Snare",
  41: "Low Floor Tom",
  42: "Closed Hi-Hat",
  43: "High Floor Tom",
  44: "Pedal Hi-Hat",
  45: "Low Tom",
  46: "Open Hi-Hat",
  47: "Low-Mid Tom",
  48: "Hi-Mid Tom",
  49: "Crash Cymbal 1",
  50: "High Tom",
  51: "Ride Cymbal 1",
  52: "Chinese Cymbal",
  53: "Ride Bell",
  54: "Tambourine",
  55: "Splash Cymbal",
  56: "Cowbell",
  57: "Crash Cymbal 2",
  59: "Ride Cymbal 2",
};

/**
 * GM instrument names (program 0-127). Subset of common ones.
 */
export const GM_INSTRUMENTS: Record<number, string> = {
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
  // Drums are not a GM program but we mark drum tracks specially
};
