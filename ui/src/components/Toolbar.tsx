import { useState, useCallback } from "react";
import { type Theme, themeColors } from "../theme";
import ViewSwitch, { type ViewMode } from "./ViewSwitch";
import CopyButton from "./CopyButton";
import ExportButton from "./ExportButton";
import type { Song } from "../model/types";

const KEYS = [
  "C", "Cm", "C#", "C#m",
  "D", "Dm", "D#", "D#m",
  "Eb", "Ebm",
  "E", "Em",
  "F", "Fm", "F#", "F#m",
  "G", "Gm", "G#", "G#m",
  "Ab", "Abm",
  "A", "Am", "A#", "A#m",
  "Bb", "Bbm",
  "B", "Bm",
];

const TIME_SIGNATURES: [number, number][] = [
  [2, 4], [3, 4], [4, 4], [5, 4], [6, 4], [7, 4],
  [3, 8], [5, 8], [6, 8], [7, 8], [9, 8], [11, 8], [12, 8],
];

interface ToolbarProps {
  song: Song;
  isPlaying: boolean;
  isLooping: boolean;
  viewMode: ViewMode;
  abcCode: string;
  streaming: boolean;
  onPlay: () => void;
  onPause: () => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onTempoChange: (bpm: number) => void;
  onTimeSignatureChange: (ts: [number, number]) => void;
  onKeyChange: (key: string) => void;
  onViewModeChange: (mode: ViewMode) => void;
  theme?: Theme;
}

export default function Toolbar({
  song,
  isPlaying,
  isLooping,
  viewMode,
  abcCode,
  streaming,
  onPlay,
  onPause,
  onStop,
  onToggleLoop,
  onTempoChange,
  onTimeSignatureChange,
  onKeyChange,
  onViewModeChange,
  theme = "light",
}: ToolbarProps) {
  const colors = themeColors(theme);
  const [editingTempo, setEditingTempo] = useState(false);
  const [tempoInput, setTempoInput] = useState(String(song.tempo));

  const handleTempoSubmit = useCallback(() => {
    const bpm = parseInt(tempoInput, 10);
    if (!isNaN(bpm) && bpm >= 20 && bpm <= 300) {
      onTempoChange(bpm);
    } else {
      setTempoInput(String(song.tempo));
    }
    setEditingTempo(false);
  }, [tempoInput, onTempoChange, song.tempo]);

  const ghostBtnStyle: React.CSSProperties = {
    padding: "2px 6px",
    fontSize: 11,
    fontWeight: 500,
    lineHeight: "18px",
    cursor: "pointer",
    border: `1px solid ${colors.exportBorder}`,
    borderRadius: 5,
    backgroundColor: colors.exportBg,
    color: colors.exportText,
    transition: "all 0.15s ease",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    outline: "none",
    minWidth: 26,
    height: 24,
  };

  const activeBtnStyle: React.CSSProperties = {
    ...ghostBtnStyle,
    backgroundColor: colors.accentMuted,
    color: colors.accent,
    borderColor: colors.accent,
  };

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "6px 12px",
        borderBottom: `1px solid ${colors.toolbarBorder}`,
        background: colors.toolbarBg,
        flexShrink: 0,
        transition: "all 0.2s ease",
        gap: 8,
      }}
    >
      <style>{`
        .toolbar-btn:hover { background-color: ${colors.exportHover} !important; color: ${colors.switchActiveText} !important; }
        .toolbar-btn:focus-visible { box-shadow: inset 0 0 0 1.5px ${colors.accent} !important; outline: none; }
        .toolbar-select { appearance: none; -webkit-appearance: none; }
      `}</style>

      {/* Left: green dot + label + transport */}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <div
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              backgroundColor: colors.accent,
              flexShrink: 0,
            }}
          />
          <span
            style={{
              fontSize: 11,
              color: colors.toolbarLabel,
              fontWeight: 600,
              letterSpacing: "0.06em",
              textTransform: "uppercase" as const,
              whiteSpace: "nowrap",
            }}
          >
            Music Composer
          </span>
        </div>

        {/* Separator */}
        <div style={{ width: 1, height: 16, backgroundColor: colors.separator, flexShrink: 0 }} />

        {/* Transport controls */}
        <div style={{ display: "flex", gap: 3, alignItems: "center" }}>
          {!isPlaying ? (
            <button
              type="button"
              className="toolbar-btn"
              onClick={onPlay}
              title="Play"
              style={ghostBtnStyle}
            >
              <svg width="10" height="12" viewBox="0 0 10 12" fill="currentColor">
                <polygon points="0,0 10,6 0,12" />
              </svg>
            </button>
          ) : (
            <button
              type="button"
              className="toolbar-btn"
              onClick={onPause}
              title="Pause"
              style={ghostBtnStyle}
            >
              <svg width="10" height="12" viewBox="0 0 10 12" fill="currentColor">
                <rect x="0" y="0" width="3" height="12" />
                <rect x="7" y="0" width="3" height="12" />
              </svg>
            </button>
          )}
          <button
            type="button"
            className="toolbar-btn"
            onClick={onStop}
            title="Stop"
            style={ghostBtnStyle}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
              <rect x="0" y="0" width="10" height="10" rx="1" />
            </svg>
          </button>
          <button
            type="button"
            className="toolbar-btn"
            onClick={onToggleLoop}
            title={isLooping ? "Disable loop" : "Enable loop"}
            style={isLooping ? activeBtnStyle : ghostBtnStyle}
          >
            <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 2l2 2-2 2" />
              <path d="M2 7V6a3 3 0 013-3h7" />
              <path d="M4 12l-2-2 2-2" />
              <path d="M12 7v1a3 3 0 01-3 3H2" />
            </svg>
          </button>
        </div>

        {/* Separator */}
        <div style={{ width: 1, height: 16, backgroundColor: colors.separator, flexShrink: 0 }} />

        {/* BPM */}
        <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
          <span style={{ fontSize: 10, color: colors.toolbarLabel, fontWeight: 500 }}>BPM</span>
          {editingTempo ? (
            <input
              type="number"
              value={tempoInput}
              onChange={(e) => setTempoInput(e.target.value)}
              onBlur={handleTempoSubmit}
              onKeyDown={(e) => { if (e.key === "Enter") handleTempoSubmit(); if (e.key === "Escape") { setTempoInput(String(song.tempo)); setEditingTempo(false); } }}
              autoFocus
              min={20}
              max={300}
              style={{
                width: 40,
                fontSize: 11,
                fontWeight: 600,
                padding: "1px 4px",
                border: `1px solid ${colors.accent}`,
                borderRadius: 4,
                backgroundColor: colors.switchBg,
                color: colors.switchActiveText,
                outline: "none",
                textAlign: "center",
              }}
            />
          ) : (
            <button
              type="button"
              className="toolbar-btn"
              onClick={() => { setTempoInput(String(song.tempo)); setEditingTempo(true); }}
              style={{
                ...ghostBtnStyle,
                fontWeight: 600,
                fontSize: 11,
                minWidth: 36,
              }}
            >
              {song.tempo}
            </button>
          )}
        </div>

        {/* Time Signature */}
        <select
          value={`${song.timeSignature[0]}/${song.timeSignature[1]}`}
          onChange={(e) => {
            const [num, den] = e.target.value.split("/").map(Number);
            onTimeSignatureChange([num, den]);
          }}
          className="toolbar-select toolbar-btn"
          style={{
            ...ghostBtnStyle,
            paddingRight: 4,
            minWidth: 36,
            fontWeight: 600,
            cursor: "pointer",
          }}
          title="Time signature"
        >
          {TIME_SIGNATURES.map(([n, d]) => (
            <option key={`${n}/${d}`} value={`${n}/${d}`}>
              {n}/{d}
            </option>
          ))}
        </select>

        {/* Key */}
        <select
          value={song.key}
          onChange={(e) => onKeyChange(e.target.value)}
          className="toolbar-select toolbar-btn"
          style={{
            ...ghostBtnStyle,
            paddingRight: 4,
            minWidth: 36,
            fontWeight: 600,
            cursor: "pointer",
          }}
          title="Key"
        >
          {KEYS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </div>

      {/* Center: ViewSwitch */}
      <ViewSwitch mode={viewMode} onChange={onViewModeChange} theme={theme} />

      {/* Right: Copy + Export */}
      <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
        <CopyButton code={abcCode} theme={theme} />
        <ExportButton song={song} abcCode={abcCode} theme={theme} />
      </div>
    </div>
  );
}
