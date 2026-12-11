import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

const MAX_NAME_LENGTH = 40;
const MAX_QUANTITY = 20;

// The ordering page runs on a shared iPad, so there is no per-device guest
// identity: each order carries the name typed in at checkout. A guests row is
// still created per order so the existing schema (orders.guest_id) is unchanged.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ guestSlug: string }> }
) {
  const { guestSlug } = await params;
  const body = await request.json();
  const name = typeof body.name === "string" ? body.name.trim().slice(0, MAX_NAME_LENGTH) : "";
  const requestedItems = (Array.isArray(body.items) ? body.items : []) as {
    menu_item_id: string;
    quantity: number;
  }[];

  if (!name) {
    return NextResponse.json({ error: "Name is required" }, { status: 400 });
  }
  if (requestedItems.length === 0) {
    return NextResponse.json({ error: "No items in order" }, { status: 400 });
  }

  const { data: menu } = await supabaseAdmin
    .from("menus")
    .select("id")
    .eq("guest_slug", guestSlug)
    .single();

  if (!menu) {
    return NextResponse.json({ error: "Menu not found" }, { status: 404 });
  }

  const itemIds = requestedItems.map((i) => i.menu_item_id);
  const { data: menuItems } = await supabaseAdmin
    .from("menu_items")
    .select("id, name")
    .eq("menu_id", menu.id)
    .eq("is_available", true)
    .in("id", itemIds);

  const menuItemById = new Map((menuItems ?? []).map((mi) => [mi.id, mi]));
  const validItems = requestedItems.filter((i) => menuItemById.has(i.menu_item_id));

  if (validItems.length === 0) {
    return NextResponse.json({ error: "No valid items in order" }, { status: 400 });
  }

  const { data: guest, error: guestError } = await supabaseAdmin
    .from("guests")
    .insert({ menu_id: menu.id, display_name: name })
    .select("id")
    .single();

  if (guestError || !guest) {
    return NextResponse.json({ error: "Failed to place order" }, { status: 500 });
  }

  const { data: order, error: orderError } = await supabaseAdmin
    .from("orders")
    .insert({ menu_id: menu.id, guest_id: guest.id, guest_name: name })
    .select()
    .single();

  if (orderError || !order) {
    return NextResponse.json({ error: "Failed to place order" }, { status: 500 });
  }

  const { data: orderItems, error: itemsError } = await supabaseAdmin
    .from("order_items")
    .insert(
      validItems.map((i) => ({
        order_id: order.id,
        menu_id: menu.id,
        menu_item_id: i.menu_item_id,
        item_name: menuItemById.get(i.menu_item_id)!.name,
        quantity: Math.min(MAX_QUANTITY, Math.max(1, Math.floor(i.quantity) || 1)),
      }))
    )
    .select();

  if (itemsError) {
    // Don't leave an empty order on the host's dashboard.
    await supabaseAdmin.from("orders").delete().eq("id", order.id);
    return NextResponse.json({ error: "Failed to place order" }, { status: 500 });
  }

  return NextResponse.json({ order: { ...order, order_items: orderItems ?? [] } });
}
