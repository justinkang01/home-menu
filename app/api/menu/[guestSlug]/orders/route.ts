import { NextResponse } from "next/server";
import { createOrder, getMenuBySlug } from "@/lib/db";

const MAX_NAME_LENGTH = 40;
const MAX_QUANTITY = 20;

// The ordering page runs on a shared iPad, so each order simply carries the
// name typed in at checkout.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ guestSlug: string }> }
) {
  const { guestSlug } = await params;
  const body = await request.json();
  const name = typeof body.name === "string" ? body.name.trim().slice(0, MAX_NAME_LENGTH) : "";
  const requestedItems = (Array.isArray(body.items) ? body.items : []) as {
    menu_item_id: string;
    option?: unknown;
    quantity: number;
  }[];

  if (!name) {
    return NextResponse.json({ error: "Name is required" }, { status: 400 });
  }
  if (requestedItems.length === 0) {
    return NextResponse.json({ error: "No items in order" }, { status: 400 });
  }

  const menu = getMenuBySlug(guestSlug);
  if (!menu) {
    return NextResponse.json({ error: "Menu not found" }, { status: 404 });
  }

  const result = createOrder(
    menu.id,
    name,
    requestedItems.map((i) => ({
      menu_item_id: String(i.menu_item_id),
      option: typeof i.option === "string" ? i.option : null,
      quantity: Math.min(MAX_QUANTITY, Math.max(1, Math.floor(i.quantity) || 1)),
    }))
  );

  if ("error" in result) {
    // 409 = something in the order sold out since it was added; nothing was ordered.
    return NextResponse.json(
      { error: result.error, soldOut: result.soldOut ?? [] },
      { status: result.soldOut ? 409 : 400 }
    );
  }

  return NextResponse.json({ order: result.order });
}
