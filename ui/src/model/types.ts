/**
 * Music Composer data model.
 *
 * The Piano Roll operates on this structured model.
 * ABC notation is the serialization format for AI communication.
 */

export interface NoteEvent {
  id: string;
  noteNumber: number; // MIDI 0-127
  tick: number; // start position in ticks
  duration: number; // duration in ticks
  velocity: number; // 0-127
}

export interface Track {
  id: string;
  name: string;
  instrument: string; // GM instrument name
  program: number; // MIDI program number (0-127)
  isDrum: boolean; // true = MIDI channel 10
  muted: boolean;
  solo: boolean;
  notes: NoteEvent[]; // sorted by tick
}

export interface Song {
  title: string;
  tempo: number; // BPM
  timeSignature: [number, number]; // e.g. [4, 4]
  key: string; // e.g. "C", "Em", "Bb"
  ticksPerBeat: number; // resolution, default 480
  tracks: Track[];
}

/** Selection state for AI context communication. */
export interface SelectionRegion {
  trackIds: string[];
  startTick: number | null;
  endTick: number | null;
  noteIds: string[];
}

/** Create a default empty song. */
export function createDefaultSong(): Song {
  return {
    title: "Untitled",
    tempo: 120,
    timeSignature: [4, 4],
    key: "C",
    ticksPerBeat: 480,
    tracks: [],
  };
}

/** Create a new track with defaults. */
export function createTrack(
  id: string,
  name: string,
  instrument: string,
  program: number,
  isDrum = false,
): Track {
  return {
    id,
    name,
    instrument,
    program,
    isDrum,
    muted: false,
    solo: false,
    notes: [],
  };
}
