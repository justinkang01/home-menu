import { NextResponse } from "next/server";
import { getMenuByAdminToken, replaceMenuItems } from "@/lib/db";
import { parseMenuJson, type ParsedMenuJson } from "@/lib/menuJson";
import { loadPreset } from "@/lib/menuPresets";

// Replaces all of this menu's items with the items from a preset file
// ({ preset: "<id>" }) or from uploaded JSON ({ menu: <menu json> }).
// Past orders are unaffected: order_items keep their own copy of item names.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ adminToken: string }> }
) {
  const { adminToken } = await params;
  const menu = getMenuByAdminToken(adminToken);

  if (!menu) {
    return NextResponse.json({ error: "Menu not found" }, { status: 404 });
  }

  const body = await request.json();
  let parsed: ParsedMenuJson;

  try {
    if (typeof body.preset === "string") {
      const preset = await loadPreset(body.preset);
      if (!preset) {
        return NextResponse.json({ error: "Preset not found" }, { status: 404 });
      }
      parsed = preset;
    } else if (body.menu !== undefined) {
      parsed = parseMenuJson(body.menu);
    } else {
      return NextResponse.json({ error: "Choose a preset or upload a file" }, { status: 400 });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid menu file";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  // One transaction: either the whole new menu goes in or nothing changes.
  const itemCount = replaceMenuItems(menu.id, parsed.items);
  return NextResponse.json({ name: parsed.name, itemCount });
}
