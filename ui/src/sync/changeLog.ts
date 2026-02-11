/**
 * ChangeLog: tracks user edits on the music score for delta reporting to AI.
 *
 * Records note edits, track changes, and metadata changes. On "Send to Agent",
 * the log is serialized to natural language and sent alongside the full score state.
 */

export type MusicChange =
  | { type: "add-notes"; track: string; bars: string; description: string }
  | { type: "delete-notes"; track: string; bars: string; description: string }
  | { type: "move-notes"; track: string; from: string; to: string }
  | { type: "edit-notes"; track: string; bars: string; description: string }
  | { type: "add-track"; name: string; instrument: string }
  | { type: "remove-track"; name: string }
  | { type: "change-tempo"; oldBpm: number; newBpm: number }
  | { type: "change-time-signature"; old: string; new: string }
  | { type: "change-key"; old: string; new: string }
  | { type: "edit"; summary: string }
  | { type: "toggle-mute"; track: string; muted: boolean }
  | { type: "toggle-solo"; track: string; solo: boolean };

export class ChangeLog {
  private changes: MusicChange[] = [];

  add(change: MusicChange): void {
    // Coalesce consecutive edits of the same type
    if (change.type === "edit" && this.changes.length > 0) {
      const last = this.changes[this.changes.length - 1];
      if (last.type === "edit") {
        this.changes[this.changes.length - 1] = change;
        return;
      }
    }

    // Coalesce tempo changes
    if (change.type === "change-tempo" && this.changes.length > 0) {
      const last = this.changes[this.changes.length - 1];
      if (last.type === "change-tempo") {
        this.changes[this.changes.length - 1] = {
          ...change,
          oldBpm: last.oldBpm,
        };
        return;
      }
    }

    // Coalesce key changes
    if (change.type === "change-key" && this.changes.length > 0) {
      const last = this.changes[this.changes.length - 1];
      if (last.type === "change-key") {
        this.changes[this.changes.length - 1] = {
          ...change,
          old: last.old,
        };
        return;
      }
    }

    this.changes.push(change);
  }

  serialize(): string {
    if (this.changes.length === 0) return "";

    return this.changes
      .map((c, i) => {
        const num = `${i + 1}.`;
        switch (c.type) {
          case "add-notes":
            return `${num} Added notes in ${c.track} ${c.bars}: ${c.description}`;
          case "delete-notes":
            return `${num} Deleted notes in ${c.track} ${c.bars}: ${c.description}`;
          case "move-notes":
            return `${num} Moved notes in ${c.track} from ${c.from} to ${c.to}`;
          case "edit-notes":
            return `${num} Edited notes in ${c.track} ${c.bars}: ${c.description}`;
          case "add-track":
            return `${num} Added track "${c.name}" (${c.instrument})`;
          case "remove-track":
            return `${num} Removed track "${c.name}"`;
          case "change-tempo":
            return `${num} Changed tempo from ${c.oldBpm} to ${c.newBpm} BPM`;
          case "change-time-signature":
            return `${num} Changed time signature from ${c.old} to ${c.new}`;
          case "change-key":
            return `${num} Changed key from ${c.old} to ${c.new}`;
          case "edit":
            return `${num} Edited ABC code: ${c.summary}`;
          case "toggle-mute":
            return `${num} ${c.muted ? "Muted" : "Unmuted"} track "${c.track}"`;
          case "toggle-solo":
            return `${num} ${c.solo ? "Soloed" : "Unsoloed"} track "${c.track}"`;
        }
      })
      .join("\n");
  }

  clear(): void {
    this.changes = [];
  }

  get count(): number {
    return this.changes.length;
  }

  get isEmpty(): boolean {
    return this.changes.length === 0;
  }
}
