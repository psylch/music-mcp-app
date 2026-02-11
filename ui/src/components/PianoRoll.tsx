/**
 * PianoRoll — Canvas-based piano roll for the Music Composer MCP App.
 *
 * Renders notes as colored rectangles on a time/pitch grid.
 * Supports pointer (select/move/resize), pencil (draw), and eraser (delete) tools.
 * Uses HTML Canvas for performance (not SVG).
 *
 * Architecture:
 *   - React component wraps a <canvas> element via useRef
 *   - All drawing happens in a single draw() function called via requestAnimationFrame
 *   - Native addEventListener for wheel (passive: false — React's onWheel is passive)
 *   - Mutable refs for drag/interaction state (no re-renders during drag)
 */

import { useEffect, useRef, useCallback, useState } from "react";
import type { Song, NoteEvent, Track } from "../model/types";
import {
  type CoordinateConfig,
  DEFAULT_CONFIG,
  NOTE_MIN,
  NOTE_MAX,
  NOTE_RANGE,
  PIANO_KEY_WIDTH,
  tickToX,
  xToTick,
  xToTickRaw,
  noteToY,
  yToNote,
  getBarLines,
  getBeatLines,
  getSubdivisionLines,
  getVisibleTickRange,
  getVisibleNoteRange,
  totalNoteHeight,
  midiToNoteName,
  isWhiteKey,
  isC,
} from "../utils/coordinates";

// --- Types ---

export type ToolMode = "pointer" | "pencil" | "eraser";

export interface PianoRollProps {
  song: Song;
  activeTrackId: string;
  selectedNoteIds: Set<string>;
  isPlaying: boolean;
  playbackTick: number;
  toolMode: ToolMode;
  snapDivision: number; // subdivisions per beat (1, 2, 4)
  onNotesChange: (trackId: string, notes: NoteEvent[]) => void;
  onSelectionChange: (noteIds: Set<string>) => void;
  theme: "light" | "dark";
  centerTrigger?: number; // increment to re-center viewport on note content
}

// --- Theme colors ---

function getColors(theme: "light" | "dark") {
  if (theme === "dark") {
    return {
      bg: "#09090b",
      gridBeat: "#3f3f46",
      gridBar: "#52525b",
      gridSub: "#27272a",
      pianoWhite: "#27272a",
      pianoBlack: "#18181b",
      pianoWhiteHover: "#3f3f46",
      pianoBlackHover: "#27272a",
      pianoLabel: "#71717a",
      pianoBorder: "#3f3f46",
      noteActive: "#22c55e",
      noteDimmed: "#22c55e",
      noteSelected: "#4ade80",
      selectionBorder: "#4ade80",
      selectionGlow: "rgba(74, 222, 128, 0.3)",
      marquee: "rgba(74, 222, 128, 0.15)",
      marqueeBorder: "#4ade80",
      cursor: "#4ade80",
      ghostColors: [
        "rgba(96, 165, 250, 0.20)", // blue
        "rgba(251, 191, 36, 0.20)", // amber
        "rgba(251, 113, 133, 0.20)", // rose
        "rgba(168, 85, 247, 0.20)", // purple
      ],
      rowAlt: "rgba(255,255,255,0.015)",
    };
  }
  return {
    bg: "#fafafa",
    gridBeat: "#e4e4e7",
    gridBar: "#d4d4d8",
    gridSub: "#f4f4f5",
    pianoWhite: "#ffffff",
    pianoBlack: "#d4d4d8",
    pianoWhiteHover: "#f4f4f5",
    pianoBlackHover: "#e4e4e7",
    pianoLabel: "#71717a",
    pianoBorder: "#e4e4e7",
    noteActive: "#16a34a",
    noteDimmed: "#16a34a",
    noteSelected: "#22c55e",
    selectionBorder: "#16a34a",
    selectionGlow: "rgba(22, 163, 74, 0.25)",
    marquee: "rgba(22, 163, 74, 0.1)",
    marqueeBorder: "#16a34a",
    cursor: "#16a34a",
    ghostColors: [
      "rgba(59, 130, 246, 0.20)", // blue
      "rgba(245, 158, 11, 0.20)", // amber
      "rgba(244, 63, 94, 0.20)", // rose
      "rgba(139, 92, 246, 0.20)", // purple
    ],
    rowAlt: "rgba(0,0,0,0.02)",
  };
}

// --- Drag state (mutable refs, no re-renders) ---

interface DragState {
  active: boolean;
  type: "none" | "move" | "resize" | "marquee" | "pencil-drag" | "eraser-sweep";
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  startTick: number;
  startNote: number;
  /** For note move: the note we grabbed and its original position */
  grabbedNoteId: string | null;
  grabbedOrigTick: number;
  grabbedOrigNote: number;
  /** For note resize: the note and its original duration */
  resizeNoteId: string | null;
  resizeOrigDuration: number;
  /** For pencil drag: the newly placed note id */
  pencilNoteId: string | null;
  pencilOrigTick: number;
  /** Accumulated moves for batch selection move */
  moveOffsetTick: number;
  moveOffsetNote: number;
  moved: boolean;
}

function createDragState(): DragState {
  return {
    active: false,
    type: "none",
    startX: 0,
    startY: 0,
    currentX: 0,
    currentY: 0,
    startTick: 0,
    startNote: 0,
    grabbedNoteId: null,
    grabbedOrigTick: 0,
    grabbedOrigNote: 0,
    resizeNoteId: null,
    resizeOrigDuration: 0,
    pencilNoteId: null,
    pencilOrigTick: 0,
    moveOffsetTick: 0,
    moveOffsetNote: 0,
    moved: false,
  };
}

// --- Hit testing ---

const RESIZE_HANDLE_PX = 6; // pixels from right edge of note that counts as resize handle

function hitTestNote(
  x: number,
  y: number,
  note: NoteEvent,
  config: CoordinateConfig,
): "body" | "resize" | null {
  const nx = tickToX(note.tick, config);
  const ny = noteToY(note.noteNumber, config);
  const nw = note.duration * config.pixelsPerTick;
  const nh = config.noteHeight;

  if (x >= nx && x <= nx + nw && y >= ny && y <= ny + nh) {
    if (x >= nx + nw - RESIZE_HANDLE_PX) return "resize";
    return "body";
  }
  return null;
}

function findNoteAtPosition(
  x: number,
  y: number,
  notes: NoteEvent[],
  config: CoordinateConfig,
): { note: NoteEvent; hitType: "body" | "resize" } | null {
  // Search in reverse so topmost (last rendered) note is found first
  for (let i = notes.length - 1; i >= 0; i--) {
    const hit = hitTestNote(x, y, notes[i], config);
    if (hit) return { note: notes[i], hitType: hit };
  }
  return null;
}

// --- Component ---

let noteIdCounter = 0;
function generateNoteId(): string {
  return `n_${Date.now()}_${++noteIdCounter}`;
}

export default function PianoRoll({
  song,
  activeTrackId,
  selectedNoteIds,
  isPlaying,
  playbackTick,
  toolMode,
  snapDivision,
  onNotesChange,
  onSelectionChange,
  theme,
  centerTrigger,
}: PianoRollProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 800, height: 500 });

  // Coordinate config as ref (zoom/scroll changes frequently)
  // Deep-copy viewportOffset so mutations don't affect DEFAULT_CONFIG
  const configRef = useRef<CoordinateConfig>({
    ...DEFAULT_CONFIG,
    ticksPerBeat: song.ticksPerBeat,
    timeSignature: song.timeSignature,
    viewportOffset: { ...DEFAULT_CONFIG.viewportOffset },
  });

  // Keep config in sync with song
  useEffect(() => {
    configRef.current.ticksPerBeat = song.ticksPerBeat;
    configRef.current.timeSignature = song.timeSignature;
  }, [song.ticksPerBeat, song.timeSignature]);

  // Center viewport on note content when triggered by tool input
  useEffect(() => {
    if (!centerTrigger) return;
    const allNotes = song.tracks.flatMap((t) => t.notes);
    if (allNotes.length === 0) return;
    const config = configRef.current;
    const canvas = canvasRef.current;
    const canvasH = canvas ? canvas.getBoundingClientRect().height : 400;
    // Find vertical bounding box of notes
    let minNote = NOTE_MAX;
    let maxNote = NOTE_MIN;
    for (const n of allNotes) {
      if (n.noteNumber < minNote) minNote = n.noteNumber;
      if (n.noteNumber > maxNote) maxNote = n.noteNumber;
    }
    // Center vertically on the note range with some padding
    const midNote = (minNote + maxNote) / 2;
    const midRow = NOTE_MAX - midNote;
    config.viewportOffset.y = Math.max(0, midRow * config.noteHeight - canvasH / 2);
    // Reset horizontal scroll to start
    config.viewportOffset.x = 0;
  }, [centerTrigger, song.tracks]);

  // Drag state
  const dragRef = useRef<DragState>(createDragState());
  const marqueeJustFinished = useRef(false);

  // Hovered note for cursor changes
  const hoveredRef = useRef<{ noteId: string | null; hitType: "body" | "resize" | null }>({
    noteId: null,
    hitType: null,
  });

  // Track cursor style
  const [cursorStyle, setCursorStyle] = useState("default");

  // Props as refs for use in callbacks
  const songRef = useRef(song);
  songRef.current = song;
  const activeTrackIdRef = useRef(activeTrackId);
  activeTrackIdRef.current = activeTrackId;
  const selectedRef = useRef(selectedNoteIds);
  selectedRef.current = selectedNoteIds;
  const toolModeRef = useRef(toolMode);
  toolModeRef.current = toolMode;
  const snapRef = useRef(snapDivision);
  snapRef.current = snapDivision;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const playbackTickRef = useRef(playbackTick);
  playbackTickRef.current = playbackTick;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  // Animation frame id
  const rafRef = useRef<number>(0);

  // Get active track
  const getActiveTrack = useCallback((): Track | undefined => {
    return songRef.current.tracks.find((t) => t.id === activeTrackIdRef.current);
  }, []);

  // --- Drawing ---

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const config = configRef.current;
    const colors = getColors(themeRef.current);
    const w = canvas.width;
    const h = canvas.height;
    const dpr = window.devicePixelRatio || 1;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const logicalW = w / dpr;
    const logicalH = h / dpr;

    // 1. Background
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, logicalW, logicalH);

    // 2. Alternating row shading (black keys)
    const visNotes = getVisibleNoteRange(logicalH, config);
    for (let note = visNotes.lowNote; note <= visNotes.highNote; note++) {
      if (!isWhiteKey(note)) {
        const y = noteToY(note, config);
        ctx.fillStyle = colors.rowAlt;
        ctx.fillRect(PIANO_KEY_WIDTH, y, logicalW - PIANO_KEY_WIDTH, config.noteHeight);
      }
    }

    // 3. Grid lines
    const visTicks = getVisibleTickRange(logicalW, config);

    // Subdivision lines (thinnest)
    if (snapRef.current > 1) {
      ctx.strokeStyle = colors.gridSub;
      ctx.lineWidth = 0.5;
      const subLines = getSubdivisionLines(visTicks.startTick, visTicks.endTick, config, snapRef.current);
      ctx.beginPath();
      for (const tick of subLines) {
        const x = tickToX(tick, config);
        if (x < PIANO_KEY_WIDTH) continue;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, logicalH);
      }
      ctx.stroke();
    }

    // Beat lines
    ctx.strokeStyle = colors.gridBeat;
    ctx.lineWidth = 0.5;
    const beatLines = getBeatLines(visTicks.startTick, visTicks.endTick, config);
    ctx.beginPath();
    for (const tick of beatLines) {
      const x = tickToX(tick, config);
      if (x < PIANO_KEY_WIDTH) continue;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, logicalH);
    }
    ctx.stroke();

    // Bar lines (thickest)
    ctx.strokeStyle = colors.gridBar;
    ctx.lineWidth = 1;
    const barLines = getBarLines(visTicks.startTick, visTicks.endTick, config);
    ctx.beginPath();
    for (const tick of barLines) {
      const x = tickToX(tick, config);
      if (x < PIANO_KEY_WIDTH) continue;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, logicalH);
    }
    ctx.stroke();

    // Horizontal lines (note boundaries) — only C notes get thicker lines
    ctx.lineWidth = 0.5;
    for (let note = visNotes.lowNote; note <= visNotes.highNote; note++) {
      const y = noteToY(note, config) + config.noteHeight;
      if (isC(note)) {
        ctx.strokeStyle = colors.gridBar;
        ctx.lineWidth = 1;
      } else {
        ctx.strokeStyle = colors.gridBeat;
        ctx.lineWidth = 0.3;
      }
      ctx.beginPath();
      ctx.moveTo(PIANO_KEY_WIDTH, y);
      ctx.lineTo(logicalW, y);
      ctx.stroke();
    }

    // 4. Ghost notes (other tracks at 20% opacity)
    const activeTrack = getActiveTrack();
    let ghostColorIdx = 0;
    for (const track of songRef.current.tracks) {
      if (track.id === activeTrackIdRef.current) continue;
      if (track.muted) continue;

      const ghostColor = colors.ghostColors[ghostColorIdx % colors.ghostColors.length];
      ghostColorIdx++;

      for (const note of track.notes) {
        const nx = tickToX(note.tick, config);
        const nw = note.duration * config.pixelsPerTick;
        const ny = noteToY(note.noteNumber, config);

        if (nx + nw < PIANO_KEY_WIDTH || nx > logicalW) continue;
        if (ny + config.noteHeight < 0 || ny > logicalH) continue;

        ctx.fillStyle = ghostColor;
        ctx.fillRect(
          Math.max(nx, PIANO_KEY_WIDTH),
          ny + 1,
          nw - (nx < PIANO_KEY_WIDTH ? PIANO_KEY_WIDTH - nx : 0),
          config.noteHeight - 2,
        );
      }
    }

    // 5. Active track notes
    if (activeTrack) {
      const selected = selectedRef.current;
      const drag = dragRef.current;

      for (const note of activeTrack.notes) {
        let drawTick = note.tick;
        let drawNote = note.noteNumber;
        let drawDuration = note.duration;
        const isSelected = selected.has(note.id);

        // Apply drag offset for moving/resizing
        if (drag.active && drag.type === "move" && isSelected) {
          drawTick += drag.moveOffsetTick;
          drawNote += drag.moveOffsetNote;
        }
        if (drag.active && drag.type === "resize" && note.id === drag.resizeNoteId) {
          drawDuration = Math.max(
            configRef.current.ticksPerBeat / (snapRef.current || 4),
            drag.resizeOrigDuration + drag.moveOffsetTick,
          );
        }
        if (drag.active && drag.type === "pencil-drag" && note.id === drag.pencilNoteId) {
          drawDuration = Math.max(
            configRef.current.ticksPerBeat / (snapRef.current || 4),
            note.duration,
          );
        }

        const nx = tickToX(drawTick, config);
        const nw = drawDuration * config.pixelsPerTick;
        const ny = noteToY(drawNote, config);

        if (nx + nw < PIANO_KEY_WIDTH || nx > logicalW) continue;
        if (ny + config.noteHeight < 0 || ny > logicalH) continue;

        // Velocity maps to brightness: low velocity = dimmer, high velocity = brighter
        const velRatio = note.velocity / 127;
        const alpha = 0.4 + velRatio * 0.6;

        const clippedX = Math.max(nx, PIANO_KEY_WIDTH);
        const clippedW = nw - (nx < PIANO_KEY_WIDTH ? PIANO_KEY_WIDTH - nx : 0);
        const noteY = ny + 1;
        const noteH = config.noteHeight - 2;

        // Note body
        ctx.globalAlpha = alpha;
        ctx.fillStyle = isSelected ? colors.noteSelected : colors.noteActive;
        ctx.fillRect(clippedX, noteY, clippedW, noteH);
        ctx.globalAlpha = 1;

        // Selection highlight
        if (isSelected) {
          ctx.strokeStyle = colors.selectionBorder;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(clippedX, noteY, clippedW, noteH);

          // Glow
          ctx.shadowColor = colors.selectionGlow;
          ctx.shadowBlur = 6;
          ctx.strokeRect(clippedX, noteY, clippedW, noteH);
          ctx.shadowColor = "transparent";
          ctx.shadowBlur = 0;
        }

        // Resize handle (subtle right-edge indicator for selected notes)
        if (isSelected && clippedW > RESIZE_HANDLE_PX * 2) {
          ctx.fillStyle = colors.selectionBorder;
          ctx.globalAlpha = 0.5;
          ctx.fillRect(clippedX + clippedW - 2, noteY, 2, noteH);
          ctx.globalAlpha = 1;
        }
      }
    }

    // 6. Marquee selection rectangle
    if (dragRef.current.active && dragRef.current.type === "marquee") {
      const d = dragRef.current;
      const mx = Math.min(d.startX, d.currentX);
      const my = Math.min(d.startY, d.currentY);
      const mw = Math.abs(d.currentX - d.startX);
      const mh = Math.abs(d.currentY - d.startY);

      ctx.fillStyle = colors.marquee;
      ctx.fillRect(mx, my, mw, mh);
      ctx.strokeStyle = colors.marqueeBorder;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(mx, my, mw, mh);
      ctx.setLineDash([]);
    }

    // 7. Playback cursor
    if (isPlayingRef.current || playbackTickRef.current > 0) {
      const cx = tickToX(playbackTickRef.current, config);
      if (cx >= PIANO_KEY_WIDTH && cx <= logicalW) {
        ctx.strokeStyle = colors.cursor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, 0);
        ctx.lineTo(cx, logicalH);
        ctx.stroke();
      }
    }

    // 8. Piano keyboard (left edge)
    drawPianoKeys(ctx, config, colors, logicalH);
  }, [getActiveTrack]);

  // --- Piano Keys Drawing ---

  function drawPianoKeys(
    ctx: CanvasRenderingContext2D,
    config: CoordinateConfig,
    colors: ReturnType<typeof getColors>,
    canvasHeight: number,
  ) {
    // Background
    ctx.fillStyle = colors.pianoBlack;
    ctx.fillRect(0, 0, PIANO_KEY_WIDTH, canvasHeight);

    const visNotes = getVisibleNoteRange(canvasHeight, config);

    // Draw white keys first, then black keys on top
    for (let note = visNotes.lowNote; note <= visNotes.highNote; note++) {
      const y = noteToY(note, config);
      const h = config.noteHeight;

      if (isWhiteKey(note)) {
        ctx.fillStyle = colors.pianoWhite;
        ctx.fillRect(0, y, PIANO_KEY_WIDTH - 1, h);
      }
    }

    for (let note = visNotes.lowNote; note <= visNotes.highNote; note++) {
      const y = noteToY(note, config);
      const h = config.noteHeight;

      if (!isWhiteKey(note)) {
        ctx.fillStyle = colors.pianoBlack;
        ctx.fillRect(0, y, PIANO_KEY_WIDTH * 0.65, h);
      }

      // C note labels
      if (isC(note)) {
        ctx.fillStyle = colors.pianoLabel;
        ctx.font = "9px system-ui, sans-serif";
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillText(midiToNoteName(note), PIANO_KEY_WIDTH - 4, y + h / 2);
      }
    }

    // Right border
    ctx.strokeStyle = colors.pianoBorder;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PIANO_KEY_WIDTH, 0);
    ctx.lineTo(PIANO_KEY_WIDTH, canvasHeight);
    ctx.stroke();
  }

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

  // --- Canvas DPR setup + initial draw ---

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

  // --- Redraw on data changes ---

  useEffect(() => {
    draw();
  }, [song, activeTrackId, selectedNoteIds, playbackTick, theme, toolMode, draw]);

  // --- Playback animation loop ---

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

  // --- Wheel handler (native, passive: false) ---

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
        const newPpTick = Math.max(0.02, Math.min(2, config.pixelsPerTick * factor));

        // Zoom toward mouse position
        const rect = canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const tickAtMouse = xToTickRaw(mouseX, config);

        config.pixelsPerTick = newPpTick;
        // Adjust offset so tick at mouse stays at same screen position
        config.viewportOffset.x = tickAtMouse * newPpTick - (mouseX - PIANO_KEY_WIDTH);
        config.viewportOffset.x = Math.max(0, config.viewportOffset.x);
      } else if (e.shiftKey) {
        // Vertical zoom
        const factor = e.deltaY > 0 ? 0.9 : 1.1;
        const newNoteH = Math.max(4, Math.min(40, config.noteHeight * factor));

        const rect = canvas.getBoundingClientRect();
        const mouseY = e.clientY - rect.top;
        const noteAtMouse = yToNote(mouseY, config);

        config.noteHeight = newNoteH;
        config.viewportOffset.y = (NOTE_MAX - noteAtMouse) * newNoteH - mouseY;
        config.viewportOffset.y = Math.max(0, Math.min(totalNoteHeight(config) - canvas.getBoundingClientRect().height, config.viewportOffset.y));
      } else {
        // Horizontal scroll
        config.viewportOffset.x = Math.max(0, config.viewportOffset.x + e.deltaX + e.deltaY);
      }

      draw();
    };

    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", handleWheel);
  }, [draw]);

  // --- Mouse handlers ---

  const getCanvasCoords = useCallback((e: React.MouseEvent): { x: number; y: number } => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }, []);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0) return;
      const { x, y } = getCanvasCoords(e);
      if (x < PIANO_KEY_WIDTH) return; // Click on piano keys

      const config = configRef.current;
      const track = getActiveTrack();
      if (!track) return;

      const drag = dragRef.current;
      drag.startX = x;
      drag.startY = y;
      drag.currentX = x;
      drag.currentY = y;
      drag.startTick = xToTick(x, config, snapRef.current);
      drag.startNote = yToNote(y, config);
      drag.moved = false;
      drag.moveOffsetTick = 0;
      drag.moveOffsetNote = 0;

      const mode = toolModeRef.current;
      const hit = findNoteAtPosition(x, y, track.notes, config);

      if (mode === "pointer") {
        if (hit) {
          const { note, hitType } = hit;
          if (hitType === "resize") {
            // Start resize
            drag.active = true;
            drag.type = "resize";
            drag.resizeNoteId = note.id;
            drag.resizeOrigDuration = note.duration;
            if (!selectedRef.current.has(note.id)) {
              onSelectionChange(new Set([note.id]));
            }
          } else {
            // Start move
            drag.active = true;
            drag.type = "move";
            drag.grabbedNoteId = note.id;
            drag.grabbedOrigTick = note.tick;
            drag.grabbedOrigNote = note.noteNumber;

            if (e.metaKey || e.ctrlKey) {
              // Toggle selection
              const newSel = new Set(selectedRef.current);
              if (newSel.has(note.id)) {
                newSel.delete(note.id);
              } else {
                newSel.add(note.id);
              }
              onSelectionChange(newSel);
            } else if (!selectedRef.current.has(note.id)) {
              onSelectionChange(new Set([note.id]));
            }
          }
        } else {
          // Start marquee
          drag.active = true;
          drag.type = "marquee";
        }
      } else if (mode === "pencil") {
        if (hit) {
          // Pencil on existing note: select it (allow move)
          drag.active = true;
          drag.type = "move";
          drag.grabbedNoteId = hit.note.id;
          drag.grabbedOrigTick = hit.note.tick;
          drag.grabbedOrigNote = hit.note.noteNumber;
          if (!selectedRef.current.has(hit.note.id)) {
            onSelectionChange(new Set([hit.note.id]));
          }
        } else {
          // Place new note
          const tick = xToTick(x, config, snapRef.current);
          const noteNum = yToNote(y, config);
          const defaultDuration = config.ticksPerBeat; // 1 beat
          const newNote: NoteEvent = {
            id: generateNoteId(),
            noteNumber: noteNum,
            tick,
            duration: defaultDuration,
            velocity: 80,
          };

          const newNotes = [...track.notes, newNote].sort((a, b) => a.tick - b.tick);
          onNotesChange(track.id, newNotes);
          onSelectionChange(new Set([newNote.id]));

          drag.active = true;
          drag.type = "pencil-drag";
          drag.pencilNoteId = newNote.id;
          drag.pencilOrigTick = tick;
        }
      } else if (mode === "eraser") {
        if (hit) {
          // Delete note
          const newNotes = track.notes.filter((n) => n.id !== hit.note.id);
          onNotesChange(track.id, newNotes);
          const newSel = new Set(selectedRef.current);
          newSel.delete(hit.note.id);
          onSelectionChange(newSel);

          drag.active = true;
          drag.type = "eraser-sweep";
        }
      }

      e.preventDefault();
    },
    [getCanvasCoords, getActiveTrack, onNotesChange, onSelectionChange],
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      const { x, y } = getCanvasCoords(e);
      const config = configRef.current;
      const drag = dragRef.current;

      // Update cursor based on what's under the mouse
      if (!drag.active) {
        const track = getActiveTrack();
        const mode = toolModeRef.current;

        if (x < PIANO_KEY_WIDTH) {
          setCursorStyle("default");
        } else if (mode === "pencil") {
          setCursorStyle("crosshair");
        } else if (mode === "eraser") {
          setCursorStyle("pointer");
        } else if (track) {
          const hit = findNoteAtPosition(x, y, track.notes, config);
          if (hit) {
            hoveredRef.current = { noteId: hit.note.id, hitType: hit.hitType };
            setCursorStyle(hit.hitType === "resize" ? "ew-resize" : "grab");
          } else {
            hoveredRef.current = { noteId: null, hitType: null };
            setCursorStyle("default");
          }
        }
        return;
      }

      drag.currentX = x;
      drag.currentY = y;

      if (Math.abs(x - drag.startX) > 3 || Math.abs(y - drag.startY) > 3) {
        drag.moved = true;
      }

      if (drag.type === "move") {
        const currentTick = xToTick(x, config, snapRef.current);
        const currentNote = yToNote(y, config);
        drag.moveOffsetTick = currentTick - drag.startTick;
        drag.moveOffsetNote = currentNote - drag.startNote;
        setCursorStyle("grabbing");
        draw();
      } else if (drag.type === "resize") {
        const currentTick = xToTick(x, config, snapRef.current);
        drag.moveOffsetTick = currentTick - drag.startTick;
        draw();
      } else if (drag.type === "marquee") {
        draw();
      } else if (drag.type === "pencil-drag") {
        // Extend note duration
        const track = getActiveTrack();
        if (track && drag.pencilNoteId) {
          const currentTick = xToTick(x, config, snapRef.current);
          const newDuration = Math.max(
            config.ticksPerBeat / (snapRef.current || 4),
            currentTick - drag.pencilOrigTick,
          );
          const newNotes = track.notes.map((n) =>
            n.id === drag.pencilNoteId ? { ...n, duration: newDuration } : n,
          );
          onNotesChange(track.id, newNotes);
        }
      } else if (drag.type === "eraser-sweep") {
        const track = getActiveTrack();
        if (track) {
          const hit = findNoteAtPosition(x, y, track.notes, config);
          if (hit) {
            const newNotes = track.notes.filter((n) => n.id !== hit.note.id);
            onNotesChange(track.id, newNotes);
            const newSel = new Set(selectedRef.current);
            newSel.delete(hit.note.id);
            onSelectionChange(newSel);
          }
        }
      }
    },
    [getCanvasCoords, getActiveTrack, onNotesChange, onSelectionChange, draw],
  );

  const handleMouseUp = useCallback(
    (e: React.MouseEvent) => {
      const drag = dragRef.current;
      if (!drag.active) return;

      const config = configRef.current;
      const track = getActiveTrack();

      if (drag.type === "move" && drag.moved && track) {
        // Apply move offset to all selected notes
        const selected = selectedRef.current;
        const newNotes = track.notes.map((n) => {
          if (selected.has(n.id)) {
            return {
              ...n,
              tick: Math.max(0, n.tick + drag.moveOffsetTick),
              noteNumber: Math.max(NOTE_MIN, Math.min(NOTE_MAX, n.noteNumber + drag.moveOffsetNote)),
            };
          }
          return n;
        });
        onNotesChange(track.id, newNotes.sort((a, b) => a.tick - b.tick));
      } else if (drag.type === "resize" && track && drag.resizeNoteId) {
        const newDuration = Math.max(
          config.ticksPerBeat / (snapRef.current || 4),
          drag.resizeOrigDuration + drag.moveOffsetTick,
        );
        const newNotes = track.notes.map((n) =>
          n.id === drag.resizeNoteId ? { ...n, duration: newDuration } : n,
        );
        onNotesChange(track.id, newNotes);
      } else if (drag.type === "marquee" && track) {
        // Select all notes within marquee rectangle
        const mx = Math.min(drag.startX, drag.currentX);
        const my = Math.min(drag.startY, drag.currentY);
        const mw = Math.abs(drag.currentX - drag.startX);
        const mh = Math.abs(drag.currentY - drag.startY);

        if (mw > 5 && mh > 5) {
          const newSel = new Set<string>();
          for (const note of track.notes) {
            const nx = tickToX(note.tick, config);
            const nw = note.duration * config.pixelsPerTick;
            const ny = noteToY(note.noteNumber, config);
            const nh = config.noteHeight;

            // Check if note rectangle intersects marquee
            if (nx + nw >= mx && nx <= mx + mw && ny + nh >= my && ny <= my + mh) {
              newSel.add(note.id);
            }
          }

          if (e.shiftKey || e.metaKey || e.ctrlKey) {
            // Add to existing selection
            for (const id of selectedRef.current) newSel.add(id);
          }

          onSelectionChange(newSel);
          marqueeJustFinished.current = true;
        }
      }

      // Reset drag state
      Object.assign(drag, createDragState());
      draw();
    },
    [getActiveTrack, onNotesChange, onSelectionChange, draw],
  );

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      if (marqueeJustFinished.current) {
        marqueeJustFinished.current = false;
        return;
      }

      // For pointer mode: click on empty = deselect
      if (toolModeRef.current === "pointer" && !dragRef.current.moved) {
        const { x, y } = getCanvasCoords(e);
        if (x < PIANO_KEY_WIDTH) return;

        const track = getActiveTrack();
        if (!track) return;

        const hit = findNoteAtPosition(x, y, track.notes, configRef.current);
        if (!hit && selectedRef.current.size > 0 && !(e.metaKey || e.ctrlKey)) {
          onSelectionChange(new Set());
        }
      }
    },
    [getCanvasCoords, getActiveTrack, onSelectionChange],
  );

  const handleMouseLeave = useCallback(() => {
    const drag = dragRef.current;
    if (drag.active) {
      // Cancel drag on leave
      Object.assign(drag, createDragState());
      draw();
    }
  }, [draw]);

  // --- Keyboard shortcuts ---

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Delete selected notes
      if (e.key === "Delete" || e.key === "Backspace") {
        const track = getActiveTrack();
        if (!track) return;
        const selected = selectedRef.current;
        if (selected.size === 0) return;

        const newNotes = track.notes.filter((n) => !selected.has(n.id));
        onNotesChange(track.id, newNotes);
        onSelectionChange(new Set());
        e.preventDefault();
      }

      // Select all (Cmd+A)
      if ((e.metaKey || e.ctrlKey) && e.key === "a") {
        const track = getActiveTrack();
        if (!track) return;
        onSelectionChange(new Set(track.notes.map((n) => n.id)));
        e.preventDefault();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [getActiveTrack, onNotesChange, onSelectionChange]);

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
          cursor: cursorStyle,
        }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onClick={handleClick}
        onMouseLeave={handleMouseLeave}
      />
    </div>
  );
}
