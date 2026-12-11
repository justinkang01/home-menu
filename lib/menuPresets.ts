import "server-only";
import { promises as fs } from "fs";
import path from "path";
import { parseMenuJson, type ParsedMenuJson } from "@/lib/menuJson";

// Menu files committed to the repo in menu-presets/*.json. Adding or editing a
// file there and deploying makes it show up in the admin dashboard's picker.
const PRESET_DIR = path.join(process.cwd(), "menu-presets");
const PRESET_ID = /^[a-z0-9][a-z0-9_-]*$/i;

export type PresetSummary = { id: string; name: string; itemCount: number; error?: string };

async function readPreset(id: string): Promise<ParsedMenuJson> {
  const text = await fs.readFile(path.join(PRESET_DIR, `${id}.json`), "utf8");
  return parseMenuJson(JSON.parse(text));
}

export async function listPresets(): Promise<PresetSummary[]> {
  let files: string[];
  try {
    files = await fs.readdir(PRESET_DIR);
  } catch {
    return [];
  }

  const ids = files
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length))
    .filter((id) => PRESET_ID.test(id))
    .sort();

  return Promise.all(
    ids.map(async (id) => {
      try {
        const menu = await readPreset(id);
        return { id, name: menu.name ?? id, itemCount: menu.items.length };
      } catch (err) {
        return { id, name: id, itemCount: 0, error: err instanceof Error ? err.message : "Invalid file" };
      }
    })
  );
}

export async function loadPreset(id: string): Promise<ParsedMenuJson | null> {
  if (!PRESET_ID.test(id)) return null;
  const presets = await listPresets();
  if (!presets.some((p) => p.id === id && !p.error)) return null;
  return readPreset(id);
}
