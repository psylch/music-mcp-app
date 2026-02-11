import { useState, useCallback } from "react";
import { type Theme, themeColors, TRACK_COLORS } from "../theme";
import type { Track } from "../model/types";
import { GM_INSTRUMENTS } from "../utils/midiUtils";

/** Common instruments for the add-track form. */
const INSTRUMENT_OPTIONS = [
  { name: "Piano", program: 0 },
  { name: "Electric Piano", program: 4 },
  { name: "Acoustic Guitar", program: 25 },
  { name: "Electric Guitar", program: 27 },
  { name: "Electric Bass", program: 33 },
  { name: "Violin", program: 40 },
  { name: "Strings", program: 48 },
  { name: "Trumpet", program: 56 },
  { name: "Alto Sax", program: 65 },
  { name: "Flute", program: 73 },
  { name: "Synth Lead", program: 80 },
  { name: "Drums", program: -1 },
];

interface TrackPanelProps {
  tracks: Track[];
  activeTrackId: string | null;
  onSelectTrack: (trackId: string) => void;
  onToggleMute: (trackId: string) => void;
  onToggleSolo: (trackId: string) => void;
  onAddTrack: (name: string, instrument: string, program: number, isDrum: boolean) => void;
  onRemoveTrack: (trackId: string) => void;
  theme?: Theme;
}

export default function TrackPanel({
  tracks,
  activeTrackId,
  onSelectTrack,
  onToggleMute,
  onToggleSolo,
  onAddTrack,
  onRemoveTrack,
  theme = "light",
}: TrackPanelProps) {
  const colors = themeColors(theme);
  const trackColors = theme === "dark" ? TRACK_COLORS.dark : TRACK_COLORS.light;
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTrackName, setNewTrackName] = useState("");
  const [newTrackProgram, setNewTrackProgram] = useState(0);

  const handleAddTrack = useCallback(() => {
    const name = newTrackName.trim() || INSTRUMENT_OPTIONS.find((i) => i.program === newTrackProgram)?.name || "Track";
    const isDrum = newTrackProgram === -1;
    const program = isDrum ? 0 : newTrackProgram;
    const instrument = isDrum ? "Drums" : (GM_INSTRUMENTS[program] || name);
    onAddTrack(name, instrument, program, isDrum);
    setNewTrackName("");
    setNewTrackProgram(0);
    setShowAddForm(false);
  }, [newTrackName, newTrackProgram, onAddTrack]);

  return (
    <div
      style={{
        width: 130,
        minWidth: 130,
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        borderRight: `1px solid ${colors.trackPanelBorder}`,
        backgroundColor: colors.trackPanelBg,
        overflow: "hidden",
      }}
    >
      <style>{`
        .track-row:hover { background-color: ${colors.switchHoverBg} !important; }
        .track-btn:hover { opacity: 1 !important; }
        .track-btn:focus-visible { box-shadow: inset 0 0 0 1.5px ${colors.accent}; outline: none; }
        .track-remove:hover { color: #ef4444 !important; }
      `}</style>

      {/* Track list */}
      <div style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        {tracks.map((track, index) => {
          const isActive = track.id === activeTrackId;
          const trackColor = trackColors[index % trackColors.length];

          return (
            <div
              key={track.id}
              className="track-row"
              onClick={() => onSelectTrack(track.id)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "6px 8px",
                cursor: "pointer",
                borderLeft: isActive ? `3px solid ${trackColor}` : "3px solid transparent",
                backgroundColor: isActive ? colors.trackActive : "transparent",
                transition: "all 0.15s ease",
                position: "relative",
              }}
            >
              {/* Color dot */}
              <div
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  backgroundColor: trackColor,
                  flexShrink: 0,
                }}
              />

              {/* Track name */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: isActive ? 600 : 400,
                    color: isActive ? colors.switchActiveText : colors.switchInactiveText,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {track.name}
                </div>
              </div>

              {/* Mute / Solo buttons */}
              <div style={{ display: "flex", gap: 2, flexShrink: 0 }}>
                <button
                  type="button"
                  className="track-btn"
                  onClick={(e) => { e.stopPropagation(); onToggleMute(track.id); }}
                  title={track.muted ? "Unmute" : "Mute"}
                  style={{
                    width: 18,
                    height: 18,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 9,
                    fontWeight: 700,
                    border: "none",
                    borderRadius: 3,
                    cursor: "pointer",
                    backgroundColor: track.muted ? "rgba(239,68,68,0.15)" : "transparent",
                    color: track.muted ? "#ef4444" : colors.switchInactiveText,
                    opacity: track.muted ? 1 : 0.5,
                    transition: "all 0.15s ease",
                    outline: "none",
                  }}
                >
                  M
                </button>
                <button
                  type="button"
                  className="track-btn"
                  onClick={(e) => { e.stopPropagation(); onToggleSolo(track.id); }}
                  title={track.solo ? "Unsolo" : "Solo"}
                  style={{
                    width: 18,
                    height: 18,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 9,
                    fontWeight: 700,
                    border: "none",
                    borderRadius: 3,
                    cursor: "pointer",
                    backgroundColor: track.solo ? "rgba(234,179,8,0.15)" : "transparent",
                    color: track.solo ? "#eab308" : colors.switchInactiveText,
                    opacity: track.solo ? 1 : 0.5,
                    transition: "all 0.15s ease",
                    outline: "none",
                  }}
                >
                  S
                </button>
              </div>

              {/* Remove button (on hover) */}
              <button
                type="button"
                className="track-btn track-remove"
                onClick={(e) => { e.stopPropagation(); onRemoveTrack(track.id); }}
                title="Remove track"
                style={{
                  position: "absolute",
                  right: 2,
                  top: 2,
                  width: 14,
                  height: 14,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 10,
                  border: "none",
                  borderRadius: 2,
                  cursor: "pointer",
                  backgroundColor: "transparent",
                  color: colors.switchInactiveText,
                  opacity: 0,
                  transition: "all 0.15s ease",
                  outline: "none",
                }}
              >
                x
              </button>
            </div>
          );
        })}
      </div>

      {/* Add track */}
      <div style={{ borderTop: `1px solid ${colors.trackPanelBorder}`, padding: 6 }}>
        {showAddForm ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <input
              type="text"
              placeholder="Track name"
              value={newTrackName}
              onChange={(e) => setNewTrackName(e.target.value)}
              style={{
                fontSize: 11,
                padding: "3px 6px",
                border: `1px solid ${colors.switchBorder}`,
                borderRadius: 4,
                backgroundColor: colors.switchBg,
                color: colors.switchActiveText,
                outline: "none",
              }}
            />
            <select
              value={newTrackProgram}
              onChange={(e) => setNewTrackProgram(Number(e.target.value))}
              style={{
                fontSize: 11,
                padding: "3px 4px",
                border: `1px solid ${colors.switchBorder}`,
                borderRadius: 4,
                backgroundColor: colors.switchBg,
                color: colors.switchActiveText,
                outline: "none",
              }}
            >
              {INSTRUMENT_OPTIONS.map((inst) => (
                <option key={inst.program} value={inst.program}>
                  {inst.name}
                </option>
              ))}
            </select>
            <div style={{ display: "flex", gap: 4 }}>
              <button
                type="button"
                onClick={handleAddTrack}
                style={{
                  flex: 1,
                  fontSize: 10,
                  fontWeight: 600,
                  padding: "3px 6px",
                  border: "none",
                  borderRadius: 4,
                  backgroundColor: colors.accent,
                  color: "#fff",
                  cursor: "pointer",
                }}
              >
                Add
              </button>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                style={{
                  flex: 1,
                  fontSize: 10,
                  fontWeight: 500,
                  padding: "3px 6px",
                  border: `1px solid ${colors.switchBorder}`,
                  borderRadius: 4,
                  backgroundColor: "transparent",
                  color: colors.switchInactiveText,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowAddForm(true)}
            style={{
              width: "100%",
              fontSize: 11,
              fontWeight: 500,
              padding: "4px 8px",
              border: `1px dashed ${colors.switchBorder}`,
              borderRadius: 4,
              backgroundColor: "transparent",
              color: colors.switchInactiveText,
              cursor: "pointer",
              transition: "all 0.15s ease",
            }}
          >
            + Add Track
          </button>
        )}
      </div>
    </div>
  );
}
