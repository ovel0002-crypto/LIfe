import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * The Life playbook for Claude Duet lives in /duet at the repo root so it can be pasted into
 * Duet (Settings → Rules), packaged as a skill, and served to Duet through the connector.
 */
const DUET_DIR = fileURLToPath(new URL("../../../duet/", import.meta.url));

function read(name: string, fallback: string): string {
  try {
    return readFileSync(DUET_DIR + name, "utf8");
  } catch {
    return fallback;
  }
}

/** Full playbook (served by the get_playbook tool). */
export function playbook(): string {
  return read("playbook.md", "Playbook missing: see duet/playbook.md in the Life repo.");
}

/** Short standing rules (sent as the MCP server's instructions, so Duet always has them). */
export function rules(): string {
  return read("rules.md", "Life is the user's to-do list. Read get_playbook before planning.");
}
