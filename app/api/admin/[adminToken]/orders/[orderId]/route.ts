import { NextResponse } from "next/server";
import { getMenuByAdminToken, setOrderStatus } from "@/lib/db";
import type { OrderStatus } from "@/lib/types";

const VALID_STATUSES: OrderStatus[] = ["pending", "preparing", "served"];

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ adminToken: string; orderId: string }> }
) {
  const { adminToken, orderId } = await params;
  const menu = getMenuByAdminToken(adminToken);

  if (!menu) {
    return NextResponse.json({ error: "Menu not found" }, { status: 404 });
  }

  const body = await request.json();
  const status = body.status as OrderStatus;

  if (!VALID_STATUSES.includes(status)) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }

  const order = setOrderStatus(menu.id, orderId, status);

  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  return NextResponse.json({ order });
}
