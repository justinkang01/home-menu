// Menu JSON format, shared by preset files in menu-presets/ and uploaded files.
//
// {
//   "name": "Winter menu",              // optional label
//   "items": [
//     { "name": "Latte", "category": "Drinks", "options": ["iced", "hot"] },
//     { "name": "First Snow", "category": "Drinks", "description": "milk punch · marshmallow · jasmine", "options": ["iced"] },
//     { "name": "Gumbo", "category": "Food", "available": false }
//   ]
// }
//
// "options": two or more -> the guest picks one per drink on the iPad;
// exactly one -> shown as a label (e.g. "hot"), nothing to pick.
// A bare array of items is accepted too. Items keep the order they're listed in.

export type MenuJsonItem = {
  name: string;
  category: string | null;
  description: string | null;
  options: string[];
  is_available: boolean;
};

export type ParsedMenuJson = { name: string | null; items: MenuJsonItem[] };

const MAX_ITEMS = 200;
const MAX_FIELD_LENGTH = 120;
const MAX_OPTIONS = 6;
const MAX_OPTION_LENGTH = 20;

function optionalString(value: unknown, field: string, index: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new Error(`Item ${index + 1}: "${field}" must be text`);
  return value.trim().slice(0, MAX_FIELD_LENGTH) || null;
}

// Cleans up an options list: trims, drops blanks and case-insensitive duplicates.
// Throws with a readable message if it isn't a list of short text values.
export function normalizeOptions(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((o) => typeof o !== "string")) {
    throw new Error('"options" must be a list of text, like ["iced", "hot"]');
  }
  const seen = new Set<string>();
  const options = (value as string[])
    .map((o) => o.trim())
    .filter((o) => o && !seen.has(o.toLowerCase()) && seen.add(o.toLowerCase()));
  if (options.length > MAX_OPTIONS) throw new Error(`At most ${MAX_OPTIONS} options per item`);
  if (options.some((o) => o.length > MAX_OPTION_LENGTH)) {
    throw new Error(`Options must be ${MAX_OPTION_LENGTH} characters or fewer`);
  }
  return options;
}

export function parseMenuJson(raw: unknown): ParsedMenuJson {
  const root = Array.isArray(raw) ? { items: raw } : raw;
  if (!root || typeof root !== "object" || !Array.isArray((root as { items?: unknown }).items)) {
    throw new Error('Expected an object with an "items" list (or just a list of items)');
  }

  const { name, items } = root as { name?: unknown; items: unknown[] };
  if (items.length === 0) throw new Error("The menu has no items");
  if (items.length > MAX_ITEMS) throw new Error(`Too many items (max ${MAX_ITEMS})`);

  const parsed = items.map((item, index) => {
    if (!item || typeof item !== "object") throw new Error(`Item ${index + 1} isn't an object`);
    const { name, category, description, options, available } = item as Record<string, unknown>;
    const itemName = optionalString(name, "name", index);
    if (!itemName) throw new Error(`Item ${index + 1} is missing a "name"`);
    if (available !== undefined && typeof available !== "boolean") {
      throw new Error(`Item ${index + 1}: "available" must be true or false`);
    }
    let itemOptions: string[];
    try {
      itemOptions = normalizeOptions(options);
    } catch (err) {
      throw new Error(`Item ${index + 1}: ${(err as Error).message}`);
    }
    return {
      name: itemName,
      category: optionalString(category, "category", index),
      description: optionalString(description, "description", index),
      options: itemOptions,
      is_available: available ?? true,
    };
  });

  return {
    name: typeof name === "string" && name.trim() ? name.trim().slice(0, MAX_FIELD_LENGTH) : null,
    items: parsed,
  };
}
