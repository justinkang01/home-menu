// Menu JSON format, shared by preset files in menu-presets/ and uploaded files.
//
// {
//   "name": "Winter menu",              // optional label
//   "items": [
//     { "name": "First Snow", "category": "Drinks", "description": "milk punch · marshmallow · jasmine" },
//     { "name": "Gumbo", "category": "Food", "available": false }
//   ]
// }
//
// A bare array of items is accepted too. Items keep the order they're listed in.

export type MenuJsonItem = {
  name: string;
  category: string | null;
  description: string | null;
  is_available: boolean;
};

export type ParsedMenuJson = { name: string | null; items: MenuJsonItem[] };

const MAX_ITEMS = 200;
const MAX_FIELD_LENGTH = 120;

function optionalString(value: unknown, field: string, index: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new Error(`Item ${index + 1}: "${field}" must be text`);
  return value.trim().slice(0, MAX_FIELD_LENGTH) || null;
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
    const { name, category, description, available } = item as Record<string, unknown>;
    const itemName = optionalString(name, "name", index);
    if (!itemName) throw new Error(`Item ${index + 1} is missing a "name"`);
    if (available !== undefined && typeof available !== "boolean") {
      throw new Error(`Item ${index + 1}: "available" must be true or false`);
    }
    return {
      name: itemName,
      category: optionalString(category, "category", index),
      description: optionalString(description, "description", index),
      is_available: available ?? true,
    };
  });

  return {
    name: typeof name === "string" && name.trim() ? name.trim().slice(0, MAX_FIELD_LENGTH) : null,
    items: parsed,
  };
}
