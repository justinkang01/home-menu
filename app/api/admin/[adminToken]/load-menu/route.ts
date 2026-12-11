import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getMenuByAdminToken } from "@/lib/adminAuth";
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
  const menu = await getMenuByAdminToken(adminToken);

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

  const { data: oldItems } = await supabaseAdmin
    .from("menu_items")
    .select("id")
    .eq("menu_id", menu.id);

  // Insert the new items first so a failure never leaves the menu empty.
  const { data: newItems, error: insertError } = await supabaseAdmin
    .from("menu_items")
    .insert(parsed.items.map((item, index) => ({ ...item, menu_id: menu.id, sort_order: index })))
    .select();

  if (insertError || !newItems) {
    return NextResponse.json({ error: "Failed to load menu" }, { status: 500 });
  }

  const oldIds = (oldItems ?? []).map((i) => i.id);
  if (oldIds.length > 0) {
    const { error: deleteError } = await supabaseAdmin
      .from("menu_items")
      .delete()
      .eq("menu_id", menu.id)
      .in("id", oldIds);

    if (deleteError) {
      return NextResponse.json(
        { error: "Loaded the new items but couldn't remove the old ones. Delete them by hand." },
        { status: 500 }
      );
    }
  }

  return NextResponse.json({ name: parsed.name, itemCount: newItems.length });
}
