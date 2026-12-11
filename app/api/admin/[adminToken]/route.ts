import { NextResponse } from "next/server";
import { getMenuByAdminToken, listMenuItems, listOrders } from "@/lib/db";
import { lanBaseUrls } from "@/lib/network";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ adminToken: string }> }
) {
  const { adminToken } = await params;
  const menu = getMenuByAdminToken(adminToken);

  if (!menu) {
    return NextResponse.json({ error: "Menu not found" }, { status: 404 });
  }

  const port = process.env.PORT || new URL(request.url).port || "3000";

  return NextResponse.json({
    menu,
    items: listMenuItems(menu.id),
    orders: listOrders(menu.id),
    ipadBaseUrls: lanBaseUrls(port),
  });
}
