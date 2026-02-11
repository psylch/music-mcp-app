import { type Theme, themeColors } from "../theme";
import type { Song, SelectionRegion } from "../model/types";
import { ticksPerBar } from "../utils/coordinates";

interface StatusBarProps {
  song: Song;
  selection: SelectionRegion;
  streaming: boolean;
  theme?: Theme;
}

function formatSelectionText(selection: SelectionRegion, song: Song): string {
  if (selection.noteIds.length === 0 && selection.trackIds.length === 0) {
    return "No selection";
  }

  const parts: string[] = [];

  if (selection.trackIds.length > 0) {
    const trackNames = selection.trackIds
      .map((id) => {
        const track = song.tracks.find((t) => t.id === id);
        return track ? `V:${track.id}` : id;
      });
    parts.push(trackNames.join("+"));
  }

  if (selection.startTick !== null && selection.endTick !== null) {
    const config = {
      ticksPerBeat: song.ticksPerBeat,
      timeSignature: song.timeSignature,
      pixelsPerTick: 0.15,
      noteHeight: 14,
      viewportOffset: { x: 0, y: 0 },
    };
    const barLen = ticksPerBar(config);
    const startBar = Math.floor(selection.startTick / barLen) + 1;
    const endBar = Math.floor(selection.endTick / barLen) + 1;
    if (startBar === endBar) {
      parts.push(`bar ${startBar}`);
    } else {
      parts.push(`bars ${startBar}-${endBar}`);
    }
  }

  if (selection.noteIds.length > 0) {
    parts.push(`${selection.noteIds.length} note${selection.noteIds.length !== 1 ? "s" : ""}`);
  }

  return parts.join(" ") + " selected";
}

export default function StatusBar({ song, selection, streaming, theme = "light" }: StatusBarProps) {
  const colors = themeColors(theme);
  const selectionText = formatSelectionText(selection, song);

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "4px 12px",
        borderTop: `1px solid ${colors.statusBarBorder}`,
        backgroundColor: colors.statusBarBg,
        flexShrink: 0,
        minHeight: 28,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {streaming && (
          <span
            className="streaming-indicator"
            style={{
              fontSize: 11,
              fontWeight: 500,
              color: colors.accent,
              animation: "streaming-pulse 2s ease-in-out infinite",
            }}
          >
            Receiving music...
          </span>
        )}
        {!streaming && (
          <span
            style={{
              fontSize: 11,
              color: colors.statusBarText,
            }}
          >
            {selectionText}
          </span>
        )}
      </div>
    </div>
  );
}
