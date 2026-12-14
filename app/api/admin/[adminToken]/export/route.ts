import { getMenuByAdminToken, listAllOrderLines } from "@/lib/db";

// Times in the CSV are shown in the cafe's time zone (the server may run in UTC).
const CAFE_TIME_ZONE = process.env.CAFE_TIME_ZONE || "America/New_York";

function localDateAndTime(iso: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: CAFE_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value])
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute} ${parts.dayPeriod}`,
  };
}

function csvCell(value: string | number) {
  const text = String(value);
  // Quote anything with commas, quotes or newlines; neutralize spreadsheet formulas.
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

// GET /api/admin/<token>/export            -> all orders
// GET /api/admin/<token>/export?day=today  -> today's orders (cafe time zone)
// GET /api/admin/<token>/export?day=2026-12-13
// One row per item ordered, so the file sorts and filters easily in a spreadsheet.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ adminToken: string }> }
) {
  const { adminToken } = await params;
  const menu = getMenuByAdminToken(adminToken);

  if (!menu) {
    return new Response("Menu not found", { status: 404 });
  }

  const dayParam = new URL(request.url).searchParams.get("day");
  const day = dayParam === "today" ? localDateAndTime(new Date().toISOString()).date : dayParam;
  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return new Response('Use ?day=today or ?day=YYYY-MM-DD', { status: 400 });
  }

  // Short, readable order numbers in the order they came in (1, 2, 3, ...).
  const orderNumbers = new Map<string, number>();
  const rows = listAllOrderLines(menu.id)
    .map((line) => {
      if (!orderNumbers.has(line.order_id)) orderNumbers.set(line.order_id, orderNumbers.size + 1);
      return { ...line, ...localDateAndTime(line.created_at), number: orderNumbers.get(line.order_id)! };
    })
    .filter((line) => !day || line.date === day);

  const header = ["Date", "Time", "Order #", "Name", "Item", "Option", "Quantity", "Status"];
  const body = rows.map((r) =>
    [r.date, r.time, r.number, r.guest_name, r.item_name, r.option ?? "", r.quantity, r.status]
      .map(csvCell)
      .join(",")
  );
  const csv = [header.join(","), ...body].join("\r\n") + "\r\n";

  const slug = menu.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "orders";
  const filename = `${slug}-orders${day ? `-${day}` : ""}.csv`;

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
