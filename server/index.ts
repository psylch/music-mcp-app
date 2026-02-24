import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  registerAppTool,
  registerAppResource,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import fs from "node:fs/promises";
import path from "node:path";

const DIST_DIR = path.join(import.meta.dirname, "..", "..", "dist");

export function createServer(): McpServer {
  const server = new McpServer({
    name: "abc-music-app",
    version: "0.1.0",
  });

  const resourceUri = "ui://abc-music-app/index.html";

  registerAppTool(
    server,
    "music_compose",
    {
      title: "Music Composer",
      description: `Interactive multi-track music composition with piano roll editor. Generates and edits music in ABC notation. Supports melody, harmony, bass, drums, any genre or time signature.

ABC notation guide:
- Header: X:1, T:title, M:time_sig, L:1/16, Q:1/4=tempo, K:key
- Voice definitions: V:1 name="Name" program=N (GM program number)
- Drum track: V:N name="Drums" perc=true
- Note content per voice: [V:1] notes | notes |
- Notes: C D E F G A B (octave 4), c d e f g a b (octave 5), C, (octave 3)
- Sharps: ^C, Flats: _B, Naturals: =F
- Chords: [CEG], Rests: z
- Duration: number after note (C2 = double, C/2 = half), based on L: unit length`,
      inputSchema: {
        abcNotation: z
          .string()
          .describe(
            "Music score in ABC notation with V: voice markers for multi-track. " +
              "Include header (X, T, M, L, Q, K) and voice definitions.",
          ),
      },
      _meta: {
        ui: { resourceUri },
      },
    },
    async ({ abcNotation }) => {
      const trackCount = (abcNotation.match(/^V:/gm) || []).length;
      const barCount = (abcNotation.match(/\|/g) || []).length;
      return {
        content: [
          {
            type: "text" as const,
            text: `Rendered music composition (${trackCount} tracks, ~${barCount} bars, ${abcNotation.length} chars)`,
          },
        ],
      };
    },
  );

  registerAppResource(
    server,
    resourceUri,
    resourceUri,
    { mimeType: RESOURCE_MIME_TYPE },
    async () => {
      const html = await fs.readFile(
        path.join(DIST_DIR, "index.html"),
        "utf-8",
      );
      return {
        contents: [
          {
            uri: resourceUri,
            mimeType: RESOURCE_MIME_TYPE,
            text: html,
            _meta: {
              ui: {
                height: 560,
                csp: {
                  // SoundFont CDN for instrument samples (if using soundfont-player)
                  connectDomains: ["https://gleitz.github.io"],
                },
              },
            },
          },
        ],
      };
    },
  );

  return server;
}

async function main() {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Server failed to start:", err);
  process.exit(1);
});
