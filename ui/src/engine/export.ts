/**
 * Export utilities for MIDI and ABC files.
 */

import type { Song } from "../model/types";

/** Trigger a file download in the browser. */
function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Export song as a simple MIDI file.
 *
 * For v1, we build a minimal MIDI file manually (Type 1, multi-track).
 * This avoids an external dependency on @tonejs/midi.
 */
export function exportMidi(song: Song): void {
  const midi = buildMidiBytes(song);
  const blob = new Blob([midi as BlobPart], { type: "audio/midi" });
  const safeName = song.title.replace(/[^a-zA-Z0-9_-]/g, "_") || "untitled";
  downloadBlob(blob, `${safeName}.mid`);
}

/** Export ABC text as a .abc file. */
export function exportAbc(abcCode: string, title: string): void {
  const blob = new Blob([abcCode], { type: "text/plain" });
  const safeName = title.replace(/[^a-zA-Z0-9_-]/g, "_") || "untitled";
  downloadBlob(blob, `${safeName}.abc`);
}

// ---- Minimal MIDI file builder ----

function buildMidiBytes(song: Song): Uint8Array {
  const ticksPerQuarterNote = song.ticksPerBeat;
  const chunks: Uint8Array[] = [];

  // Header chunk
  const numTracks = song.tracks.length + 1; // +1 for tempo/time sig track
  const header = new Uint8Array(14);
  writeAscii(header, 0, "MThd");
  writeUint32(header, 4, 6); // chunk length
  writeUint16(header, 8, 1); // format type 1
  writeUint16(header, 10, numTracks);
  writeUint16(header, 12, ticksPerQuarterNote);
  chunks.push(header);

  // Track 0: tempo + time signature meta events
  const tempoTrack: number[] = [];
  // Time signature
  addDelta(tempoTrack, 0);
  tempoTrack.push(0xFF, 0x58, 0x04);
  tempoTrack.push(song.timeSignature[0]); // numerator
  tempoTrack.push(Math.log2(song.timeSignature[1])); // denominator as power of 2
  tempoTrack.push(24); // MIDI clocks per metronome click
  tempoTrack.push(8);  // 32nd notes per MIDI quarter note

  // Tempo (microseconds per beat)
  const usPerBeat = Math.round(60_000_000 / song.tempo);
  addDelta(tempoTrack, 0);
  tempoTrack.push(0xFF, 0x51, 0x03);
  tempoTrack.push((usPerBeat >> 16) & 0xFF);
  tempoTrack.push((usPerBeat >> 8) & 0xFF);
  tempoTrack.push(usPerBeat & 0xFF);

  // End of track
  addDelta(tempoTrack, 0);
  tempoTrack.push(0xFF, 0x2F, 0x00);

  chunks.push(buildTrackChunk(tempoTrack));

  // Note tracks
  for (let i = 0; i < song.tracks.length; i++) {
    const track = song.tracks[i];
    const channel = track.isDrum ? 9 : Math.min(i, 8); // channel 10 (0-indexed 9) for drums
    const trackData: number[] = [];

    // Track name
    addDelta(trackData, 0);
    trackData.push(0xFF, 0x03);
    const nameBytes = new TextEncoder().encode(track.name);
    addVarLen(trackData, nameBytes.length);
    trackData.push(...nameBytes);

    // Program change (skip for drums)
    if (!track.isDrum) {
      addDelta(trackData, 0);
      trackData.push(0xC0 | channel, track.program);
    }

    // Sort notes by tick for proper delta encoding
    const sortedNotes = [...track.notes].sort((a, b) => a.tick - b.tick);

    // Build note-on/note-off event list
    const events: { tick: number; type: "on" | "off"; note: number; velocity: number }[] = [];
    for (const note of sortedNotes) {
      events.push({ tick: note.tick, type: "on", note: note.noteNumber, velocity: note.velocity });
      events.push({ tick: note.tick + note.duration, type: "off", note: note.noteNumber, velocity: 0 });
    }
    events.sort((a, b) => a.tick - b.tick || (a.type === "off" ? -1 : 1));

    let lastTick = 0;
    for (const event of events) {
      const delta = event.tick - lastTick;
      addDelta(trackData, delta);
      if (event.type === "on") {
        trackData.push(0x90 | channel, event.note, event.velocity);
      } else {
        trackData.push(0x80 | channel, event.note, 0);
      }
      lastTick = event.tick;
    }

    // End of track
    addDelta(trackData, 0);
    trackData.push(0xFF, 0x2F, 0x00);

    chunks.push(buildTrackChunk(trackData));
  }

  // Concatenate all chunks
  const totalLength = chunks.reduce((sum, c) => sum + c.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

function buildTrackChunk(data: number[]): Uint8Array {
  const chunkHeader = new Uint8Array(8);
  writeAscii(chunkHeader, 0, "MTrk");
  writeUint32(chunkHeader, 4, data.length);
  const result = new Uint8Array(8 + data.length);
  result.set(chunkHeader);
  result.set(new Uint8Array(data), 8);
  return result;
}

function addDelta(arr: number[], delta: number): void {
  addVarLen(arr, delta);
}

function addVarLen(arr: number[], value: number): void {
  if (value < 0) value = 0;
  const bytes: number[] = [];
  bytes.push(value & 0x7F);
  let v = value >> 7;
  while (v > 0) {
    bytes.push((v & 0x7F) | 0x80);
    v >>= 7;
  }
  bytes.reverse();
  arr.push(...bytes);
}

function writeAscii(buf: Uint8Array, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    buf[offset + i] = str.charCodeAt(i);
  }
}

function writeUint32(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = (value >> 24) & 0xFF;
  buf[offset + 1] = (value >> 16) & 0xFF;
  buf[offset + 2] = (value >> 8) & 0xFF;
  buf[offset + 3] = value & 0xFF;
}

function writeUint16(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = (value >> 8) & 0xFF;
  buf[offset + 1] = value & 0xFF;
}
