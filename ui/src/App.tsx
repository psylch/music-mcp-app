/**
 * Music Composer MCP App -- Root Component
 *
 * Manages MCP App lifecycle, state, layout, playback, and AI communication.
 * Follows the same initialization pattern as plantuml-app.
 */

import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import {
  App as McpApp,
  PostMessageTransport,
  useHostStyles,
  useDocumentTheme,
} from "@modelcontextprotocol/ext-apps/react";
import { parseFromABC } from "./engine/abcParser";
import { serializeToABC } from "./engine/abcSerializer";
import { PlaybackEngine } from "./engine/playback";
import { ChangeLog } from "./sync/changeLog";
import { silentSync, sendToAgent } from "./sync/syncLayer";
import { themeColors } from "./theme";
import type { Song, NoteEvent, SelectionRegion } from "./model/types";
import { createDefaultSong, createTrack } from "./model/types";
import { createId } from "./utils/midiUtils";
import Toolbar from "./components/Toolbar";
import TrackPanel from "./components/TrackPanel";
import PianoRoll, { type ToolMode } from "./components/PianoRoll";
import CodeEditor from "./components/CodeEditor";
import StatusBar from "./components/StatusBar";
import SendButton from "./components/SendButton";
import { type ViewMode } from "./components/ViewSwitch";

const DEFAULT_HEIGHT = 560;

const SAMPLE_ABC = `X:1
T:Demo Song
M:4/4
L:1/16
Q:1/4=120
K:C
V:1 name="Melody" program=0
V:2 name="Bass" program=33
%
[V:1] C2E2G2c2 B2A2G2E2 | F2A2c2f2 e2d2c2A2 |
[V:2] C,4z4 G,4z4 | F,4z4 C,4z4 |`;

function App() {
  // --- Song state ---
  const [abcCode, setAbcCode] = useState<string>(SAMPLE_ABC);
  const [song, setSong] = useState<Song>(() => {
    try {
      return parseFromABC(SAMPLE_ABC);
    } catch {
      return createDefaultSong();
    }
  });
  const [streaming, setStreaming] = useState(false);
  const [activeTrackId, setActiveTrackId] = useState<string | null>(null);
  const [selectedNoteIds, setSelectedNoteIds] = useState<Set<string>>(new Set());

  // --- UI state ---
  const [viewMode, setViewMode] = useState<ViewMode>("split");
  const [toolMode, setToolMode] = useState<ToolMode>("pointer");
  const [snapDivision] = useState(4); // 1/16 note grid

  // --- Playback state ---
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [playbackTick, setPlaybackTick] = useState(0);
  const playbackEngine = useRef<PlaybackEngine | null>(null);

  // --- MCP App state ---
  const appRef = useRef<McpApp | null>(null);
  const [app, setApp] = useState<McpApp | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenAvailable, setFullscreenAvailable] = useState(false);
  const [hostHeight, setHostHeight] = useState<string>(`${DEFAULT_HEIGHT}px`);

  // --- Change tracking ---
  const changeLog = useMemo(() => new ChangeLog(), []);
  const [changeCount, setChangeCount] = useState(0);

  // --- Viewport centering trigger (incremented on tool input to tell PianoRoll to re-center) ---
  const [centerTrigger, setCenterTrigger] = useState(0);

  // --- Timers ---
  const silentSyncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const codeParseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // --- Sync flags ---
  const syncingFromCode = useRef(false);
  const syncingFromSong = useRef(false);

  // --- Theme ---
  const theme = useDocumentTheme();
  const colors = themeColors(theme);
  const rootHeight = isFullscreen ? "100vh" : hostHeight;

  // --- Selection region for AI context ---
  const selection: SelectionRegion = useMemo(() => {
    const noteIds = Array.from(selectedNoteIds);
    const trackIds = activeTrackId ? [activeTrackId] : [];

    let startTick: number | null = null;
    let endTick: number | null = null;
    if (noteIds.length > 0 && activeTrackId) {
      const track = song.tracks.find((t) => t.id === activeTrackId);
      if (track) {
        for (const note of track.notes) {
          if (selectedNoteIds.has(note.id)) {
            if (startTick === null || note.tick < startTick) startTick = note.tick;
            const noteEnd = note.tick + note.duration;
            if (endTick === null || noteEnd > endTick) endTick = noteEnd;
          }
        }
      }
    }

    return { trackIds, startTick, endTick, noteIds };
  }, [selectedNoteIds, activeTrackId, song.tracks]);

  // --- Initialize playback engine ---
  useEffect(() => {
    const engine = new PlaybackEngine();
    engine.onTick = (tick) => setPlaybackTick(tick);
    playbackEngine.current = engine;
    return () => engine.dispose();
  }, []);

  // --- Set active track on initial parse ---
  useEffect(() => {
    if (!activeTrackId && song.tracks.length > 0) {
      setActiveTrackId(song.tracks[0].id);
    }
  }, [activeTrackId, song.tracks]);

  // --- Process host context ---
  const processHostContext = useCallback(
    (ctx: Record<string, unknown> | null | undefined) => {
      if (!ctx) return;

      const availModes = ctx.availableDisplayModes as string[] | undefined;
      if (availModes) setFullscreenAvailable(availModes.includes("fullscreen"));

      const displayMode = ctx.displayMode as string | undefined;
      if (displayMode) setIsFullscreen(displayMode === "fullscreen");

      const dims = ctx.containerDimensions as Record<string, number> | undefined;
      if (dims) {
        if ("height" in dims && typeof dims.height === "number") {
          setHostHeight(`${dims.height}px`);
        } else if ("maxHeight" in dims && typeof dims.maxHeight === "number") {
          setHostHeight(`${Math.min(DEFAULT_HEIGHT, dims.maxHeight)}px`);
        }
      }
    },
    [],
  );

  // --- MCP App initialization (CRITICAL -- follows plantuml-app pattern exactly) ---
  useEffect(() => {
    const mcpApp = new McpApp(
      { name: "abc-music-app", version: "0.1.0" },
      {},
      { autoResize: false },
    );
    appRef.current = mcpApp;

    mcpApp.ontoolinput = (params) => {
      const args = params.arguments as Record<string, unknown>;
      const abc = (args.abcNotation as string) ?? "";
      setAbcCode(abc);
      try {
        const parsed = parseFromABC(abc);
        setSong(parsed);
        if (parsed.tracks.length > 0) {
          setActiveTrackId(parsed.tracks[0].id);
        }
      } catch {
        // Keep current song on parse failure
      }
      setStreaming(false);
      changeLog.clear();
      setChangeCount(0);
      setCenterTrigger((c) => c + 1);
    };

    mcpApp.ontoolinputpartial = (params) => {
      const args = params.arguments as Record<string, unknown> | undefined;
      if (args?.abcNotation) {
        const partial = args.abcNotation as string;
        setAbcCode(partial);
        setStreaming(true);
        try {
          const parsed = parseFromABC(partial);
          setSong(parsed);
        } catch {
          // Swallow parse errors during streaming
        }
      }
    };

    mcpApp.onhostcontextchanged = (params) => {
      processHostContext(params as Record<string, unknown>);
    };

    const transport = new PostMessageTransport(window.parent, window.parent);
    mcpApp
      .connect(transport)
      .then(() => {
        mcpApp.sendSizeChanged({
          width: document.documentElement.scrollWidth,
          height: DEFAULT_HEIGHT,
        });
        setApp(mcpApp);
      })
      .catch((err) => console.error("App connect failed:", err));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useHostStyles(app, app?.getHostContext());

  // Process initial host context
  useEffect(() => {
    if (!app) return;
    const ctx = app.getHostContext();
    processHostContext(ctx as Record<string, unknown> | null);
  }, [app, processHostContext]);

  // Reset hostHeight when exiting fullscreen
  const prevFullscreen = useRef(false);
  useEffect(() => {
    if (prevFullscreen.current && !isFullscreen) {
      setHostHeight(`${DEFAULT_HEIGHT}px`);
    }
    prevFullscreen.current = isFullscreen;
  }, [isFullscreen]);

  // Escape key to exit fullscreen
  useEffect(() => {
    if (!isFullscreen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        const currentApp = appRef.current;
        if (currentApp) {
          currentApp
            .requestDisplayMode({ mode: "inline" })
            .then((result) => setIsFullscreen(result.mode === "fullscreen"))
            .catch(() => setIsFullscreen(false));
        } else {
          setIsFullscreen(false);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isFullscreen]);

  // --- Bidirectional sync: Song -> ABC ---
  const songToAbc = useCallback((updatedSong: Song) => {
    if (syncingFromCode.current) return;
    syncingFromSong.current = true;
    const abc = serializeToABC(updatedSong);
    setAbcCode(abc);
    syncingFromSong.current = false;
  }, []);

  // --- Code editor change handler ---
  const handleCodeChange = useCallback(
    (newCode: string) => {
      if (syncingFromSong.current) return;
      setAbcCode(newCode);

      changeLog.add({ type: "edit", summary: "manual ABC code edit" });
      setChangeCount(changeLog.count);

      // Debounced parse
      if (codeParseTimer.current) clearTimeout(codeParseTimer.current);
      codeParseTimer.current = setTimeout(() => {
        syncingFromCode.current = true;
        try {
          const parsed = parseFromABC(newCode);
          setSong(parsed);
        } catch {
          // Keep last good state
        }
        syncingFromCode.current = false;
      }, 500);
    },
    [changeLog],
  );

  // --- Piano Roll note changes ---
  const handleNotesChange = useCallback(
    (trackId: string, newNotes: NoteEvent[]) => {
      setSong((prev) => {
        const updated = {
          ...prev,
          tracks: prev.tracks.map((t) =>
            t.id === trackId ? { ...t, notes: newNotes } : t,
          ),
        };
        songToAbc(updated);
        return updated;
      });

      changeLog.add({
        type: "edit-notes",
        track: trackId,
        bars: "",
        description: "edited notes in piano roll",
      });
      setChangeCount(changeLog.count);
    },
    [songToAbc, changeLog],
  );

  // --- Selection changes ---
  const handleSelectionChange = useCallback((noteIds: Set<string>) => {
    setSelectedNoteIds(noteIds);
  }, []);

  // --- Track operations ---
  const handleSelectTrack = useCallback((trackId: string) => {
    setActiveTrackId(trackId);
    setSelectedNoteIds(new Set());
  }, []);

  const handleToggleMute = useCallback(
    (trackId: string) => {
      setSong((prev) => ({
        ...prev,
        tracks: prev.tracks.map((t) =>
          t.id === trackId ? { ...t, muted: !t.muted } : t,
        ),
      }));
      const track = song.tracks.find((t) => t.id === trackId);
      if (track) {
        changeLog.add({ type: "toggle-mute", track: track.name, muted: !track.muted });
        setChangeCount(changeLog.count);
      }
    },
    [song.tracks, changeLog],
  );

  const handleToggleSolo = useCallback(
    (trackId: string) => {
      setSong((prev) => ({
        ...prev,
        tracks: prev.tracks.map((t) =>
          t.id === trackId ? { ...t, solo: !t.solo } : t,
        ),
      }));
      const track = song.tracks.find((t) => t.id === trackId);
      if (track) {
        changeLog.add({ type: "toggle-solo", track: track.name, solo: !track.solo });
        setChangeCount(changeLog.count);
      }
    },
    [song.tracks, changeLog],
  );

  const handleAddTrack = useCallback(
    (name: string, instrument: string, program: number, isDrum: boolean) => {
      const id = createId();
      const track = createTrack(id, name, instrument, program, isDrum);
      setSong((prev) => {
        const updated = { ...prev, tracks: [...prev.tracks, track] };
        songToAbc(updated);
        return updated;
      });
      setActiveTrackId(id);
      changeLog.add({ type: "add-track", name, instrument });
      setChangeCount(changeLog.count);
    },
    [songToAbc, changeLog],
  );

  const handleRemoveTrack = useCallback(
    (trackId: string) => {
      const track = song.tracks.find((t) => t.id === trackId);
      setSong((prev) => {
        const updated = { ...prev, tracks: prev.tracks.filter((t) => t.id !== trackId) };
        songToAbc(updated);
        if (activeTrackId === trackId) {
          setActiveTrackId(updated.tracks.length > 0 ? updated.tracks[0].id : null);
        }
        return updated;
      });
      if (track) {
        changeLog.add({ type: "remove-track", name: track.name });
        setChangeCount(changeLog.count);
      }
      playbackEngine.current?.clearTrackSynth(trackId);
    },
    [song.tracks, activeTrackId, songToAbc, changeLog],
  );

  // --- Song metadata changes ---
  const handleTempoChange = useCallback(
    (bpm: number) => {
      const oldBpm = song.tempo;
      setSong((prev) => {
        const updated = { ...prev, tempo: bpm };
        songToAbc(updated);
        return updated;
      });
      changeLog.add({ type: "change-tempo", oldBpm, newBpm: bpm });
      setChangeCount(changeLog.count);
    },
    [song.tempo, songToAbc, changeLog],
  );

  const handleTimeSignatureChange = useCallback(
    (ts: [number, number]) => {
      const old = `${song.timeSignature[0]}/${song.timeSignature[1]}`;
      setSong((prev) => {
        const updated = { ...prev, timeSignature: ts };
        songToAbc(updated);
        return updated;
      });
      changeLog.add({ type: "change-time-signature", old, new: `${ts[0]}/${ts[1]}` });
      setChangeCount(changeLog.count);
    },
    [song.timeSignature, songToAbc, changeLog],
  );

  const handleKeyChange = useCallback(
    (key: string) => {
      const oldKey = song.key;
      setSong((prev) => {
        const updated = { ...prev, key };
        songToAbc(updated);
        return updated;
      });
      changeLog.add({ type: "change-key", old: oldKey, new: key });
      setChangeCount(changeLog.count);
    },
    [song.key, songToAbc, changeLog],
  );

  // --- Playback controls ---
  const handlePlay = useCallback(async () => {
    const engine = playbackEngine.current;
    if (!engine) return;
    await engine.play(song, playbackTick);
    setIsPlaying(true);
  }, [song, playbackTick]);

  const handlePause = useCallback(() => {
    playbackEngine.current?.pause();
    setIsPlaying(false);
  }, []);

  const handleStop = useCallback(() => {
    playbackEngine.current?.stop();
    setIsPlaying(false);
    setPlaybackTick(0);
  }, []);

  const handleToggleLoop = useCallback(() => {
    playbackEngine.current?.toggleLoop();
    setIsLooping((prev) => !prev);
  }, []);

  // --- Fullscreen toggle ---
  const handleToggleFullscreen = useCallback(async () => {
    const currentApp = appRef.current;
    if (!currentApp) return;
    const target = isFullscreen ? "inline" : "fullscreen";
    try {
      const result = await currentApp.requestDisplayMode({
        mode: target as "inline" | "fullscreen",
      });
      setIsFullscreen(result.mode === "fullscreen");
    } catch {
      setIsFullscreen(!isFullscreen);
    }
  }, [isFullscreen]);

  // --- Silent sync: debounced updateModelContext ---
  useEffect(() => {
    if (silentSyncTimer.current) clearTimeout(silentSyncTimer.current);
    silentSyncTimer.current = setTimeout(() => {
      silentSync(app ?? null, abcCode, song, activeTrackId, selection);
    }, 1500);
    return () => {
      if (silentSyncTimer.current) clearTimeout(silentSyncTimer.current);
    };
  }, [app, abcCode, song, activeTrackId, selection]);

  // --- Send to Agent ---
  const handleSendToAgent = useCallback(() => {
    sendToAgent(app ?? null, changeLog, abcCode, song, activeTrackId, selection);
    setChangeCount(0);
  }, [app, changeLog, abcCode, song, activeTrackId, selection]);

  // --- Cleanup timers ---
  useEffect(() => {
    return () => {
      if (silentSyncTimer.current) clearTimeout(silentSyncTimer.current);
      if (codeParseTimer.current) clearTimeout(codeParseTimer.current);
    };
  }, []);

  // --- Keyboard shortcuts ---
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      )
        return;

      // Tool mode shortcuts
      if (e.key === "v" || e.key === "V") { setToolMode("pointer"); e.preventDefault(); }
      if (e.key === "b" || e.key === "B") { setToolMode("pencil"); e.preventDefault(); }
      if (e.key === "e" || e.key === "E") { setToolMode("eraser"); e.preventDefault(); }

      // Playback shortcuts
      if (e.key === " ") {
        e.preventDefault();
        if (isPlaying) handlePause();
        else handlePlay();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isPlaying, handlePlay, handlePause]);

  // Selection count for SendButton
  const selectionCount = selectedNoteIds.size;

  // --- Render helpers ---
  const renderPianoRoll = () => (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <PianoRoll
        song={song}
        activeTrackId={activeTrackId || ""}
        selectedNoteIds={selectedNoteIds}
        isPlaying={isPlaying}
        playbackTick={playbackTick}
        toolMode={toolMode}
        snapDivision={snapDivision}
        onNotesChange={handleNotesChange}
        onSelectionChange={handleSelectionChange}
        theme={theme}
        centerTrigger={centerTrigger}
      />
      <SendButton
        changeCount={changeCount}
        selectionCount={selectionCount}
        onClick={handleSendToAgent}
        theme={theme}
      />
    </div>
  );

  const renderCodeEditor = () => (
    <CodeEditor
      value={abcCode}
      onChange={handleCodeChange}
      readOnly={streaming}
      theme={theme}
    />
  );

  return (
    <div
      className="music-app-root"
      style={{
        width: "100%",
        height: rootHeight,
        display: "flex",
        flexDirection: "column",
        backgroundColor: colors.canvasBg,
        color: theme === "dark" ? "#e4e4e7" : "#09090b",
        transition: "background-color 0.2s, color 0.2s",
        borderRadius: isFullscreen ? 0 : undefined,
        overflow: "hidden",
      }}
    >
      {/* Global styles */}
      <style>{`
        .music-app-root:hover .fullscreen-btn { opacity: 0.7 !important; }
        .fullscreen-btn:hover { opacity: 1 !important; }
        .fullscreen-btn:focus-visible { opacity: 1 !important; outline: 2px solid ${colors.accent}; outline-offset: 1px; }
        @keyframes streaming-pulse {
          0%,100% { opacity: 0.4; }
          50% { opacity: 1; }
        }
        @media (prefers-reduced-motion: reduce) {
          .streaming-indicator { animation: none !important; opacity: 0.7 !important; }
        }
      `}</style>

      {/* Toolbar */}
      <Toolbar
        song={song}
        isPlaying={isPlaying}
        isLooping={isLooping}
        viewMode={viewMode}
        abcCode={abcCode}
        streaming={streaming}
        onPlay={handlePlay}
        onPause={handlePause}
        onStop={handleStop}
        onToggleLoop={handleToggleLoop}
        onTempoChange={handleTempoChange}
        onTimeSignatureChange={handleTimeSignatureChange}
        onKeyChange={handleKeyChange}
        onViewModeChange={setViewMode}
        theme={theme}
      />

      {/* Streaming indicator */}
      {streaming && (
        <div
          className="streaming-indicator"
          style={{
            padding: "3px 12px",
            textAlign: "center",
            fontSize: 11,
            fontWeight: 500,
            letterSpacing: "0.02em",
            flexShrink: 0,
            color: colors.accent,
            borderBottom: `1px solid ${colors.toolbarBorder}`,
            background: colors.accentMuted,
            animation: "streaming-pulse 2s ease-in-out infinite",
          }}
        >
          Receiving music...
        </div>
      )}

      {/* Main content area */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          overflow: "hidden",
          position: "relative",
        }}
      >
        {/* Track Panel */}
        <TrackPanel
          tracks={song.tracks}
          activeTrackId={activeTrackId}
          onSelectTrack={handleSelectTrack}
          onToggleMute={handleToggleMute}
          onToggleSolo={handleToggleSolo}
          onAddTrack={handleAddTrack}
          onRemoveTrack={handleRemoveTrack}
          theme={theme}
        />

        {/* Content: Piano Roll / Code Editor / Split */}
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          {viewMode === "code" && (
            <div style={{ width: "100%", height: "100%" }}>
              {renderCodeEditor()}
            </div>
          )}

          {viewMode === "pianoroll" && (
            <div style={{ width: "100%", height: "100%" }}>
              {renderPianoRoll()}
            </div>
          )}

          {viewMode === "split" && (
            <>
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  borderBottom: `1px solid ${colors.toolbarBorder}`,
                  overflow: "hidden",
                }}
              >
                {renderPianoRoll()}
              </div>
              <div
                style={{
                  height: "35%",
                  minHeight: 100,
                  overflow: "hidden",
                }}
              >
                {renderCodeEditor()}
              </div>
            </>
          )}
        </div>

        {/* Fullscreen toggle button */}
        {fullscreenAvailable && (
          <button
            className="fullscreen-btn"
            onClick={handleToggleFullscreen}
            title={isFullscreen ? "Exit fullscreen (Esc)" : "Fullscreen"}
            style={{
              position: "absolute",
              bottom: 16,
              right: 16,
              opacity: 0,
              zIndex: 20,
              width: 32,
              height: 32,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              border: `1px solid ${colors.zoomBorder}`,
              borderRadius: 6,
              background: colors.zoomBg,
              color: colors.zoomText,
              cursor: "pointer",
              fontSize: 14,
              boxShadow:
                theme === "dark"
                  ? "0 2px 8px rgba(0,0,0,0.4)"
                  : "0 1px 4px rgba(0,0,0,0.08)",
              transition: "opacity 0.2s",
            }}
          >
            {isFullscreen ? (
              <svg
                width="14"
                height="14"
                viewBox="0 0 14 14"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="4,1 4,4 1,4" />
                <polyline points="10,1 10,4 13,4" />
                <polyline points="4,13 4,10 1,10" />
                <polyline points="10,13 10,10 13,10" />
              </svg>
            ) : (
              <svg
                width="14"
                height="14"
                viewBox="0 0 14 14"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="1,5 1,1 5,1" />
                <polyline points="9,1 13,1 13,5" />
                <polyline points="13,9 13,13 9,13" />
                <polyline points="5,13 1,13 1,9" />
              </svg>
            )}
          </button>
        )}
      </div>

      {/* Status Bar */}
      <StatusBar
        song={song}
        selection={selection}
        streaming={streaming}
        theme={theme}
      />
    </div>
  );
}

export default App;
