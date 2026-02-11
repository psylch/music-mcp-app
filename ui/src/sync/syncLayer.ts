/**
 * Sync Layer: manages LLM communication via the MCP Apps protocol.
 *
 * Two channels:
 * 1. silentSync (updateModelContext) -- fires on semantic changes (debounced),
 *    keeps AI context up-to-date without triggering a response.
 * 2. sendToAgent (sendMessage) -- fires on user button click, sends delta
 *    changes + full state, triggers AI response.
 */

import type { App as McpApp } from "@modelcontextprotocol/ext-apps/react";
import type { Song, SelectionRegion } from "../model/types";
import type { ChangeLog } from "./changeLog";
import { ticksPerBar } from "../utils/coordinates";

/** Format selection region as readable text for AI context. */
function formatSelection(selection: SelectionRegion, song: Song): string {
  if (selection.noteIds.length === 0 && selection.trackIds.length === 0) {
    return "none";
  }

  const parts: string[] = [];

  if (selection.trackIds.length > 0) {
    const trackNames = selection.trackIds
      .map((id) => {
        const track = song.tracks.find((t) => t.id === id);
        return track ? `V:${track.id} (${track.name})` : `V:${id}`;
      })
      .join(", ");
    parts.push(`Tracks: ${trackNames}`);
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
    parts.push(`bars ${startBar}-${endBar}`);
  }

  if (selection.noteIds.length > 0) {
    parts.push(`${selection.noteIds.length} note${selection.noteIds.length !== 1 ? "s" : ""} selected`);
  }

  return parts.join(", ");
}

/** Get active track name for context. */
function getActiveTrackInfo(activeTrackId: string | null, song: Song): string {
  if (!activeTrackId) return "none";
  const track = song.tracks.find((t) => t.id === activeTrackId);
  if (!track) return "none";
  return `V:${track.id} (${track.name})`;
}

/**
 * Silent sync: push current score state to AI context.
 * Does NOT trigger an AI response.
 */
export async function silentSync(
  app: McpApp | null,
  abcCode: string,
  song: Song,
  activeTrackId: string | null,
  selection: SelectionRegion,
): Promise<void> {
  if (!app) return;

  const trackCount = song.tracks.length;
  const parts = [
    `[Music Composer App -- Live State]`,
    `Title: ${song.title}`,
    `Tempo: ${song.tempo} BPM | Time signature: ${song.timeSignature[0]}/${song.timeSignature[1]} | Key: ${song.key}`,
    `Tracks: ${trackCount}`,
    `Active track: ${getActiveTrackInfo(activeTrackId, song)}`,
    `Selected region: ${formatSelection(selection, song)}`,
    "",
    `Current ABC notation:`,
    abcCode,
  ];

  try {
    await app.updateModelContext({
      content: [{ type: "text", text: parts.join("\n") }],
    });
  } catch {
    // updateModelContext may not be available in all hosts / standalone mode
  }
}

/**
 * Send to Agent: send delta changes + full state to AI.
 * DOES trigger an AI response via sendMessage.
 */
export function sendToAgent(
  app: McpApp | null,
  changeLog: ChangeLog,
  abcCode: string,
  song: Song,
  activeTrackId: string | null,
  selection: SelectionRegion,
): void {
  if (!app) return;

  const delta = changeLog.serialize();
  const parts: string[] = [];

  if (delta) {
    parts.push("[Music Composer] User changes:");
    parts.push(delta);
    parts.push("");
  }

  const selText = formatSelection(selection, song);
  if (selText !== "none") {
    parts.push(`Selected region: ${selText}`);
    parts.push(
      'When the user refers to "these", "selected", or "this" without naming specific elements, they mean the above selected region.',
    );
    parts.push("");
  }

  parts.push(`Active track: ${getActiveTrackInfo(activeTrackId, song)}`);
  parts.push(`Tempo: ${song.tempo} BPM | Time signature: ${song.timeSignature[0]}/${song.timeSignature[1]} | Key: ${song.key}`);
  parts.push("");
  parts.push("Full score (ABC notation):");
  parts.push(abcCode);

  const text = parts.join("\n");

  try {
    app.sendMessage({
      role: "user",
      content: [{ type: "text", text }],
    });
  } catch {
    // sendMessage may not be available in standalone mode
  }

  changeLog.clear();
}
