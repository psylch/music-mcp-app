/**
 * Audio playback engine using Tone.js.
 *
 * For v1, uses built-in Tone.js synths (PolySynth) rather than SoundFont
 * samples to keep bundle size small. Can upgrade to SoundFont in v2.
 */

import * as Tone from "tone";
import type { Song, Track, NoteEvent } from "../model/types";
import { ticksToSeconds } from "../utils/midiUtils";

export class PlaybackEngine {
  private synths: Map<string, Tone.PolySynth> = new Map();
  private isInitialized = false;
  private scheduledEvents: number[] = [];
  private animationFrame: number | null = null;
  private _isPlaying = false;
  private _isLooping = false;
  private loopStart = 0;
  private loopEnd = 0;

  /** Callback invoked on each animation frame with the current tick position. */
  onTick: ((tick: number) => void) | null = null;

  get isPlaying(): boolean {
    return this._isPlaying;
  }

  /** Initialize Tone.js audio context (requires user gesture). */
  async init(): Promise<void> {
    if (this.isInitialized) return;
    await Tone.start();
    this.isInitialized = true;
  }

  /** Get or create a synth for a track. */
  private getSynth(track: Track): Tone.PolySynth {
    let synth = this.synths.get(track.id);
    if (synth) return synth;

    if (track.isDrum) {
      // Use a noise-based synth for drums
      synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "triangle" },
        envelope: { attack: 0.001, decay: 0.15, sustain: 0, release: 0.1 },
      }).toDestination();
    } else {
      // Use a basic synth — different waveforms per program range
      const program = track.program;
      let oscType: Tone.ToneOscillatorType = "triangle";
      if (program >= 0 && program < 8) oscType = "triangle"; // Piano
      else if (program >= 24 && program < 32) oscType = "sawtooth"; // Guitar
      else if (program >= 32 && program < 40) oscType = "sawtooth"; // Bass
      else if (program >= 40 && program < 56) oscType = "sine"; // Strings
      else if (program >= 56 && program < 80) oscType = "square"; // Brass/Wind
      else oscType = "sawtooth"; // Synth

      synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: oscType },
        envelope: { attack: 0.02, decay: 0.3, sustain: 0.4, release: 0.8 },
      }).toDestination();
    }

    synth.volume.value = -6; // Reduce volume to prevent clipping
    this.synths.set(track.id, synth);
    return synth;
  }

  /** Schedule all notes from the song and start playback. */
  async play(song: Song, startTick = 0): Promise<void> {
    await this.init();
    this.clearScheduled();

    const transport = Tone.getTransport();
    transport.bpm.value = song.tempo;
    transport.timeSignature = song.timeSignature;

    // Check for solo tracks
    const hasSolo = song.tracks.some((t) => t.solo);

    for (const track of song.tracks) {
      // Skip muted tracks; if any track is soloed, only play soloed tracks
      if (track.muted) continue;
      if (hasSolo && !track.solo) continue;

      const synth = this.getSynth(track);

      for (const note of track.notes) {
        if (note.tick + note.duration <= startTick) continue;

        const startTime = ticksToSeconds(
          Math.max(0, note.tick - startTick),
          song.tempo,
          song.ticksPerBeat,
        );
        const duration = ticksToSeconds(note.duration, song.tempo, song.ticksPerBeat);

        const eventId = transport.schedule((time) => {
          const noteName = midiNumberToToneName(note.noteNumber);
          const velocity = note.velocity / 127;
          try {
            synth.triggerAttackRelease(noteName, duration, time, velocity);
          } catch {
            // Ignore note scheduling errors
          }
        }, startTime);

        this.scheduledEvents.push(eventId);
      }
    }

    // Set up loop if enabled
    if (this._isLooping && this.loopEnd > this.loopStart) {
      transport.loop = true;
      transport.loopStart = ticksToSeconds(this.loopStart, song.tempo, song.ticksPerBeat);
      transport.loopEnd = ticksToSeconds(this.loopEnd, song.tempo, song.ticksPerBeat);
    } else {
      transport.loop = false;
    }

    transport.start();
    this._isPlaying = true;
    this.startCursorAnimation(song);
  }

  /** Pause playback. */
  pause(): void {
    Tone.getTransport().pause();
    this._isPlaying = false;
    this.stopCursorAnimation();
  }

  /** Stop playback and reset to beginning. */
  stop(): void {
    Tone.getTransport().stop();
    this._isPlaying = false;
    this.clearScheduled();
    this.stopCursorAnimation();

    // Release all notes
    for (const synth of this.synths.values()) {
      synth.releaseAll();
    }

    if (this.onTick) {
      this.onTick(0);
    }
  }

  /** Set loop region. */
  setLoop(startTick: number, endTick: number): void {
    this._isLooping = true;
    this.loopStart = startTick;
    this.loopEnd = endTick;
  }

  /** Clear loop. */
  clearLoop(): void {
    this._isLooping = false;
    Tone.getTransport().loop = false;
  }

  /** Toggle loop on/off. */
  toggleLoop(): void {
    if (this._isLooping) {
      this.clearLoop();
    } else {
      this._isLooping = true;
    }
  }

  get isLooping(): boolean {
    return this._isLooping;
  }

  /** Get current playback position in seconds. */
  getCurrentSeconds(): number {
    return Tone.getTransport().seconds;
  }

  /** Dispose all synths and clean up. */
  dispose(): void {
    this.stop();
    for (const synth of this.synths.values()) {
      synth.dispose();
    }
    this.synths.clear();
  }

  /** Clear a specific track's synth (e.g., on track removal). */
  clearTrackSynth(trackId: string): void {
    const synth = this.synths.get(trackId);
    if (synth) {
      synth.releaseAll();
      synth.dispose();
      this.synths.delete(trackId);
    }
  }

  private clearScheduled(): void {
    const transport = Tone.getTransport();
    for (const id of this.scheduledEvents) {
      transport.clear(id);
    }
    this.scheduledEvents = [];
  }

  private startCursorAnimation(song: Song): void {
    this.stopCursorAnimation();
    const loop = () => {
      if (!this._isPlaying) return;
      if (this.onTick) {
        const seconds = Tone.getTransport().seconds;
        // Convert seconds back to ticks
        const beatsPerSecond = song.tempo / 60;
        const tick = seconds * beatsPerSecond * song.ticksPerBeat;
        this.onTick(tick);
      }
      this.animationFrame = requestAnimationFrame(loop);
    };
    this.animationFrame = requestAnimationFrame(loop);
  }

  private stopCursorAnimation(): void {
    if (this.animationFrame !== null) {
      cancelAnimationFrame(this.animationFrame);
      this.animationFrame = null;
    }
  }
}

/** Convert MIDI note number to Tone.js note name (e.g., 60 -> "C4"). */
function midiNumberToToneName(noteNumber: number): string {
  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const octave = Math.floor(noteNumber / 12) - 1;
  const name = NOTE_NAMES[noteNumber % 12];
  return `${name}${octave}`;
}
