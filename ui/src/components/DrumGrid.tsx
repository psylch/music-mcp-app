/**
 * DrumGrid — Step-sequencer style drum editor for the Music Composer MCP App.
 *
 * Shown when the active track is a drum track (track.isDrum === true).
 * Y axis: named drum instruments (Kick, Snare, HH, etc.)
 * X axis: time steps (beats/subdivisions)
 * Notes are circles/dots (velocity -> size/brightness).
 * Click to toggle notes, drag for sweep-toggle.
 */

import { useEffect, useRef, useCallback, useState } from "react";
import type { Song, NoteEvent, Track } from "../model/types";
import {
  type CoordinateConfig,
  DEFAULT_CONFIG,
  getBarLines,
  getBeatLines,
  getVisibleTickRange,
} from "../utils/coordinates";

// --- GM Drum Map (Standard MIDI channel 10) ---

export interface DrumInstrument {
  name: string;
  noteNumber: number; // MIDI note for this drum
  shortName: string;
}

export const DRUM_INSTRUMENTS: DrumInstrument[] = [
  { name: "Crash", noteNumber: 49, shortName: "CRA" },
  { name: "Ride", noteNumber: 51, shortName: "RDE" },
  { name: "Open HH", noteNumber: 46, shortName: "OHH" },
  { name: "Closed HH", noteNumber: 42, shortName: "CHH" },
  { name: "High Tom", noteNumber: 50, shortName: "HIT" },
  { name: "Mid Tom", noteNumber: 47, shortName: "MDT" },
  { name: "Low Tom", noteNumber: 41, shortName: "LOT" },
  { name: "Snare", noteNumber: 38, shortName: "SNR" },
  { name: "Kick", noteNumber: 36, shortName: "KCK" },
];

const ROW_HEIGHT = 32;
const LABEL_WIDTH = 72;

// --- Types ---

export interface DrumGridProps {
  song: Song;
  activeTrackId: string;
  selectedNoteIds: Set<string>;
  isPlaying: boolean;
  playbackTick: number;
  snapDivision: number;
  onNotesChange: (trackId: string, notes: NoteEvent[]) => void;
  onSelectionChange: (noteIds: Set<string>) => void;
  theme: "light" | "dark";
}

function getColors(theme: "light" | "dark") {
  if (theme === "dark") {
    return {
      bg: "#09090b",
      rowEven: "#0f0f11",
      rowOdd: "#09090b",
      gridBeat: "#3f3f46",
      gridBar: "#52525b",
      gridSub: "#27272a",
      labelBg: "#18181b",
      labelText: "#a1a1aa",
      labelBorder: "#27272a",
      dot: "#22c55e",
      dotSelected: "#4ade80",
      dotGlow: "rgba(74, 222, 128, 0.4)",
      cursor: "#4ade80",
      hoverCell: "rgba(74, 222, 128, 0.08)",
    };
  }
  return {
    bg: "#fafafa",
    rowEven: "#f4f4f5",
    rowOdd: "#fafafa",
    gridBeat: "#e4e4e7",
    gridBar: "#d4d4d8",
    gridSub: "#f4f4f5",
    labelBg: "#ffffff",
    labelText: "#52525b",
    labelBorder: "#e4e4e7",
    dot: "#16a34a",
    dotSelected: "#22c55e",
    dotGlow: "rgba(22, 163, 74, 0.3)",
    cursor: "#16a34a",
    hoverCell: "rgba(22, 163, 74, 0.06)",
  };
}

// --- Note ID generator ---

let drumNoteIdCounter = 0;
function generateDrumNoteId(): string {
  return `dn_${Date.now()}_${++drumNoteIdCounter}`;
}

// --- Component ---

export default function DrumGrid({
  song,
  activeTrackId,
  selectedNoteIds,
  isPlaying,
  playbackTick,
  snapDivision,
  onNotesChange,
  onSelectionChange,
  theme,
}: DrumGridProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 800, height: 400 });

  const configRef = useRef<CoordinateConfig>({
    ...DEFAULT_CONFIG,
    ticksPerBeat: song.ticksPerBeat,
    timeSignature: song.timeSignature,
    noteHeight: ROW_HEIGHT,
    viewportOffset: { ...DEFAULT_CONFIG.viewportOffset },
  });

  useEffect(() => {
    configRef.current.ticksPerBeat = song.ticksPerBeat;
    configRef.current.timeSignature = song.timeSignature;
  }, [song.ticksPerBeat, song.timeSignature]);

  // Refs for callback access
  const songRef = useRef(song);
  songRef.current = song;
  const activeTrackIdRef = useRef(activeTrackId);
  activeTrackIdRef.current = activeTrackId;
  const selectedRef = useRef(selectedNoteIds);
  selectedRef.current = selectedNoteIds;
  const snapRef = useRef(snapDivision);
  snapRef.current = snapDivision;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const playbackTickRef = useRef(playbackTick);
  playbackTickRef.current = playbackTick;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const rafRef = useRef<number>(0);

  const getActiveTrack = useCallback((): Track | undefined => {
    return songRef.current.tracks.find((t) => t.id === activeTrackIdRef.current);
  }, []);

  // Map drum instruments to their row index
  const drumRowMap = useRef(new Map<number, number>());
  useEffect(() => {
    drumRowMap.current.clear();
    DRUM_INSTRUMENTS.forEach((inst, idx) => {
      drumRowMap.current.set(inst.noteNumber, idx);
    });
  }, []);

  // --- Drawing ---

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const config = configRef.current;
    const colors = getColors(themeRef.current);
    const dpr = window.devicePixelRatio || 1;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const logicalW = canvas.width / dpr;
    const logicalH = canvas.height / dpr;

    // Background
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, logicalW, logicalH);

    const totalRows = DRUM_INSTRUMENTS.length;

    // Row backgrounds (alternating)
    for (let i = 0; i < totalRows; i++) {
      const y = i * ROW_HEIGHT;
      ctx.fillStyle = i % 2 === 0 ? colors.rowEven : colors.rowOdd;
      ctx.fillRect(LABEL_WIDTH, y, logicalW - LABEL_WIDTH, ROW_HEIGHT);
    }

    // Grid lines
    const visTicks = getVisibleTickRange(logicalW, {
      ...config,
      viewportOffset: { ...config.viewportOffset },
    });

    // Override PIANO_KEY_WIDTH with LABEL_WIDTH for drum grid
    const tickToGridX = (tick: number): number => {
      return tick * config.pixelsPerTick - config.viewportOffset.x + LABEL_WIDTH;
    };

    // Subdivision lines
    if (snapRef.current > 1) {
      ctx.strokeStyle = colors.gridSub;
      ctx.lineWidth = 0.5;
      const subTicks = config.ticksPerBeat / snapRef.current;
      const first = Math.floor(visTicks.startTick / subTicks);
      const last = Math.ceil(visTicks.endTick / subTicks);
      ctx.beginPath();
      for (let i = first; i <= last; i++) {
        const x = tickToGridX(i * subTicks);
        if (x < LABEL_WIDTH) continue;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, totalRows * ROW_HEIGHT);
      }
      ctx.stroke();
    }

    // Beat lines
    ctx.strokeStyle = colors.gridBeat;
    ctx.lineWidth = 0.5;
    const beats = getBeatLines(visTicks.startTick, visTicks.endTick, config);
    ctx.beginPath();
    for (const tick of beats) {
      const x = tickToGridX(tick);
      if (x < LABEL_WIDTH) continue;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, totalRows * ROW_HEIGHT);
    }
    ctx.stroke();

    // Bar lines
    ctx.strokeStyle = colors.gridBar;
    ctx.lineWidth = 1;
    const bars = getBarLines(visTicks.startTick, visTicks.endTick, config);
    ctx.beginPath();
    for (const tick of bars) {
      const x = tickToGridX(tick);
      if (x < LABEL_WIDTH) continue;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, totalRows * ROW_HEIGHT);
    }
    ctx.stroke();

    // Row horizontal lines
    ctx.strokeStyle = colors.gridBeat;
    ctx.lineWidth = 0.3;
    for (let i = 0; i <= totalRows; i++) {
      const y = i * ROW_HEIGHT;
      ctx.beginPath();
      ctx.moveTo(LABEL_WIDTH, y);
      ctx.lineTo(logicalW, y);
      ctx.stroke();
    }

    // Notes (dots)
    const track = getActiveTrack();
    if (track) {
      const selected = selectedRef.current;

      for (const note of track.notes) {
        const rowIdx = drumRowMap.current.get(note.noteNumber);
        if (rowIdx === undefined) continue;

        const x = tickToGridX(note.tick);
        const y = rowIdx * ROW_HEIGHT + ROW_HEIGHT / 2;

        if (x < LABEL_WIDTH || x > logicalW) continue;

        const isSelected = selected.has(note.id);
        const velRatio = note.velocity / 127;

        // Dot size based on velocity (4-12px radius)
        const radius = 4 + velRatio * 8;

        if (isSelected) {
          // Glow
          ctx.shadowColor = colors.dotGlow;
          ctx.shadowBlur = 8;
        }

        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = isSelected ? colors.dotSelected : colors.dot;
        ctx.globalAlpha = 0.5 + velRatio * 0.5;
        ctx.fill();
        ctx.globalAlpha = 1;

        if (isSelected) {
          ctx.strokeStyle = colors.dotSelected;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.shadowColor = "transparent";
          ctx.shadowBlur = 0;
        }
      }
    }

    // Playback cursor
    if (isPlayingRef.current || playbackTickRef.current > 0) {
      const cx = tickToGridX(playbackTickRef.current);
      if (cx >= LABEL_WIDTH && cx <= logicalW) {
        ctx.strokeStyle = colors.cursor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, 0);
        ctx.lineTo(cx, totalRows * ROW_HEIGHT);
        ctx.stroke();
      }
    }

    // Labels (drawn last, on top)
    ctx.fillStyle = colors.labelBg;
    ctx.fillRect(0, 0, LABEL_WIDTH, totalRows * ROW_HEIGHT);

    ctx.strokeStyle = colors.labelBorder;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(LABEL_WIDTH, 0);
    ctx.lineTo(LABEL_WIDTH, totalRows * ROW_HEIGHT);
    ctx.stroke();

    for (let i = 0; i < totalRows; i++) {
      const inst = DRUM_INSTRUMENTS[i];
      const y = i * ROW_HEIGHT + ROW_HEIGHT / 2;

      ctx.fillStyle = colors.labelText;
      ctx.font = "11px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(inst.name, 8, y);

      // Row divider
      ctx.strokeStyle = colors.labelBorder;
      ctx.lineWidth = 0.3;
      ctx.beginPath();
      ctx.moveTo(0, (i + 1) * ROW_HEIGHT);
      ctx.lineTo(LABEL_WIDTH, (i + 1) * ROW_HEIGHT);
      ctx.stroke();
    }
  }, [getActiveTrack]);

  // --- Resize observer ---

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setCanvasSize({ width, height });
        }
      }
    });

    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Canvas DPR setup
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvasSize.width * dpr;
    canvas.height = canvasSize.height * dpr;
    canvas.style.width = `${canvasSize.width}px`;
    canvas.style.height = `${canvasSize.height}px`;

    draw();
  }, [canvasSize, draw]);

  // Redraw on data changes
  useEffect(() => {
    draw();
  }, [song, activeTrackId, selectedNoteIds, playbackTick, theme, draw]);

  // Playback animation
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

    const animate = () => {
      draw();
      rafRef.current = requestAnimationFrame(animate);
    };
    rafRef.current = requestAnimationFrame(animate);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, draw]);

  // Wheel handler (native)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const config = configRef.current;

      if (e.ctrlKey || e.metaKey) {
        // Horizontal zoom
        const factor = e.deltaY > 0 ? 0.9 : 1.1;
        config.pixelsPerTick = Math.max(0.02, Math.min(2, config.pixelsPerTick * factor));
      } else {
        // Horizontal scroll
        config.viewportOffset.x = Math.max(0, config.viewportOffset.x + e.deltaX + e.deltaY);
      }

      draw();
    };

    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", handleWheel);
  }, [draw]);

  // --- Click to toggle notes ---

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      if (x < LABEL_WIDTH) return;

      const config = configRef.current;
      const track = getActiveTrack();
      if (!track) return;

      // Find which drum row
      const rowIdx = Math.floor(y / ROW_HEIGHT);
      if (rowIdx < 0 || rowIdx >= DRUM_INSTRUMENTS.length) return;

      const drumInst = DRUM_INSTRUMENTS[rowIdx];
      const snap = snapRef.current || 1;
      const snapTicks = config.ticksPerBeat / snap;

      // Compute tick at mouse, snapped
      const rawTick = (x - LABEL_WIDTH + config.viewportOffset.x) / config.pixelsPerTick;
      const snappedTick = Math.round(rawTick / snapTicks) * snapTicks;

      // Check if a note already exists at this position
      const tolerance = snapTicks * 0.4;
      const existing = track.notes.find(
        (n) =>
          n.noteNumber === drumInst.noteNumber &&
          Math.abs(n.tick - snappedTick) < tolerance,
      );

      if (existing) {
        // Remove note (toggle off)
        const newNotes = track.notes.filter((n) => n.id !== existing.id);
        onNotesChange(track.id, newNotes);
        const newSel = new Set(selectedRef.current);
        newSel.delete(existing.id);
        onSelectionChange(newSel);
      } else {
        // Place note (toggle on)
        const newNote: NoteEvent = {
          id: generateDrumNoteId(),
          noteNumber: drumInst.noteNumber,
          tick: Math.max(0, snappedTick),
          duration: snapTicks, // Fixed duration for drums (1 grid unit)
          velocity: 90,
        };
        const newNotes = [...track.notes, newNote].sort((a, b) => a.tick - b.tick);
        onNotesChange(track.id, newNotes);
        onSelectionChange(new Set([newNote.id]));
      }
    },
    [getActiveTrack, onNotesChange, onSelectionChange],
  );

  return (
    <div
      ref={containerRef}
      style={{
        width: "100%",
        height: "100%",
        position: "relative",
        overflow: "hidden",
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          display: "block",
          cursor: "pointer",
        }}
        onClick={handleClick}
      />
    </div>
  );
}
