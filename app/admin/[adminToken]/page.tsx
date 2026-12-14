"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import type { Menu, MenuItem, Order, OrderStatus } from "@/lib/types";
import { MenuLoader } from "./MenuLoader";

type Snapshot = {
  menu: Menu;
  items: MenuItem[];
  orders: Order[];
  ipadBaseUrls: string[]; // this computer's addresses on the Wi-Fi, best first
};

const ORDER_POLL_MS = 2000;
const CLOCK_TICK_MS = 15_000;
const LATE_AFTER_MINUTES = 10; // order cards turn red after waiting this long

function minutesSince(iso: string, now: number) {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
}

function waitLabel(minutes: number) {
  return minutes === 0 ? "just now" : `${minutes} min`;
}

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  const copy = { ...record };
  delete copy[key];
  return copy;
}

export default function AdminPage() {
  const { adminToken } = useParams<{ adminToken: string }>();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // Clicks show up immediately; these hold the new value until the server agrees.
  const [orderOverrides, setOrderOverrides] = useState<Record<string, OrderStatus>>({});
  const [itemOverrides, setItemOverrides] = useState<Record<string, boolean>>({});

  const [managingMenu, setManagingMenu] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [newItemCategory, setNewItemCategory] = useState("");
  const [addingItem, setAddingItem] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editOptions, setEditOptions] = useState(""); // comma-separated, e.g. "iced, hot"
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [copied, setCopied] = useState(false);

  // Links the iPad can open: this computer's Wi-Fi addresses, or the hosted address.
  const ipadUrls = useMemo(() => {
    if (!snapshot || typeof window === "undefined") return [];
    const bases = snapshot.ipadBaseUrls.length > 0 ? snapshot.ipadBaseUrls : [window.location.origin];
    return bases.map((base) => `${base}/m/${snapshot.menu.guest_slug}`);
  }, [snapshot]);
  const guestUrl = ipadUrls[0] ?? "";

  const loadSnapshot = useCallback(async () => {
    const res = await fetch(`/api/admin/${adminToken}`, { cache: "no-store" });
    if (res.status === 404) {
      setNotFound(true);
      return;
    }
    if (!res.ok) return;
    setSnapshot(await res.json());
  }, [adminToken]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial client-side data fetch on mount
    loadSnapshot();
  }, [loadSnapshot]);

  // New orders from the iPad show up within a couple of seconds.
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") loadSnapshot();
    }, ORDER_POLL_MS);
    return () => clearInterval(interval);
  }, [loadSnapshot]);

  // Keeps the "waiting 3 min" labels current.
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(interval);
  }, []);

  const orders = useMemo(
    () => (snapshot?.orders ?? []).map((o) => ({ ...o, status: orderOverrides[o.id] ?? o.status })),
    [snapshot, orderOverrides]
  );
  const items = useMemo(
    () => (snapshot?.items ?? []).map((i) => ({ ...i, is_available: itemOverrides[i.id] ?? i.is_available })),
    [snapshot, itemOverrides]
  );

  // Oldest first, so the next order to make is always at the top.
  const byOldest = (a: Order, b: Order) => a.created_at.localeCompare(b.created_at);
  const newOrders = orders.filter((o) => o.status === "pending").sort(byOldest);
  const preparingOrders = orders.filter((o) => o.status === "preparing").sort(byOldest);
  const servedOrders = orders.filter((o) => o.status === "served"); // newest first

  // Show waiting orders in the browser tab title, e.g. "(2) cafe 205".
  useEffect(() => {
    if (!snapshot) return;
    document.title = newOrders.length > 0 ? `(${newOrders.length}) ${snapshot.menu.name}` : snapshot.menu.name;
  }, [snapshot, newOrders.length]);

  async function setOrderStatus(order: Order, status: OrderStatus) {
    setOrderOverrides((prev) => ({ ...prev, [order.id]: status }));
    try {
      await fetch(`/api/admin/${adminToken}/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      await loadSnapshot();
    } finally {
      setOrderOverrides((prev) => withoutKey(prev, order.id));
    }
  }

  async function setAvailability(item: MenuItem, isAvailable: boolean) {
    setItemOverrides((prev) => ({ ...prev, [item.id]: isAvailable }));
    try {
      await fetch(`/api/admin/${adminToken}/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_available: isAvailable }),
      });
      await loadSnapshot();
    } finally {
      setItemOverrides((prev) => withoutKey(prev, item.id));
    }
  }

  async function handleAddItem(e: React.FormEvent) {
    e.preventDefault();
    if (addingItem || !newItemName.trim()) return;
    setAddingItem(true);
    try {
      await fetch(`/api/admin/${adminToken}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newItemName.trim(), category: newItemCategory.trim() }),
      });
      setNewItemName("");
      await loadSnapshot();
    } finally {
      setAddingItem(false);
    }
  }

  function startEditItem(item: MenuItem) {
    setEditingItemId(item.id);
    setEditName(item.name);
    setEditCategory(item.category ?? "");
    setEditOptions(item.options.join(", "));
    setEditError(null);
    setConfirmingDelete(false);
  }

  async function saveEditItem(item: MenuItem) {
    if (savingEdit || !editName.trim()) return;
    const options = editOptions.split(",").map((o) => o.trim()).filter(Boolean);
    setSavingEdit(true);
    setEditError(null);
    try {
      const res = await fetch(`/api/admin/${adminToken}/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editName.trim(), category: editCategory.trim(), options }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setEditError(data.error ?? "Couldn't save that item.");
        return;
      }
      setEditingItemId(null);
      await loadSnapshot();
    } finally {
      setSavingEdit(false);
    }
  }

  async function deleteItem(item: MenuItem) {
    await fetch(`/api/admin/${adminToken}/items/${item.id}`, { method: "DELETE" });
    setEditingItemId(null);
    await loadSnapshot();
  }

  async function copyGuestLink() {
    await navigator.clipboard.writeText(guestUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  if (notFound) {
    return (
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center gap-2 px-4 py-10 text-center">
        <h1 className="text-xl font-semibold">Menu not found</h1>
        <p className="text-sm text-muted">Double check the admin link you were given.</p>
      </main>
    );
  }

  if (!snapshot) {
    return (
      <main className="mx-auto flex w-full max-w-lg flex-1 items-center justify-center px-4 py-10">
        <p className="text-sm text-muted">Loading...</p>
      </main>
    );
  }

  const categories = Array.from(new Set(items.map((i) => i.category || "Menu")));
  const soldOutCount = items.filter((i) => !i.is_available).length;

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-6 py-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <h1 className="text-3xl font-semibold">{snapshot.menu.name}</h1>
          <span className="flex items-center gap-1.5 text-sm text-muted">
            <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden />
            Live
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">iPad link</span>
          <code className="rounded-md bg-border-soft px-2 py-1">{guestUrl}</code>
          <button
            onClick={copyGuestLink}
            className="rounded-md border border-border bg-white px-3 py-1 hover:bg-border-soft"
          >
            {copied ? "Copied" : "Copy"}
          </button>
          <a
            href={guestUrl}
            target="_blank"
            rel="noreferrer"
            className="rounded-md border border-border bg-white px-3 py-1 hover:bg-border-soft"
          >
            Open
          </a>
          <details className="relative">
            <summary className="cursor-pointer list-none rounded-md px-2 py-1 text-muted hover:bg-border-soft">
              iPad setup
            </summary>
            <div className="absolute right-0 z-10 mt-1 w-80 rounded-lg border border-border bg-white p-3 text-xs text-muted shadow-lg">
              {`${snapshot.ipadBaseUrls.length > 0 ? "With the iPad on the same Wi-Fi, open" : "Open"} this link in Safari on the iPad, then Share → Add to Home Screen to run it full-screen.`}
              {ipadUrls.length > 1 && (
                <>
                  {" "}
                  If it doesn&apos;t load, try <code className="rounded bg-border-soft px-1">{ipadUrls[1]}</code>
                </>
              )}
            </div>
          </details>
          <details className="relative">
            <summary className="cursor-pointer list-none rounded-md border border-border bg-white px-3 py-1 hover:bg-border-soft">
              Export orders
            </summary>
            <div className="absolute right-0 z-10 mt-1 flex w-56 flex-col rounded-lg border border-border bg-white p-1 shadow-lg">
              <a
                href={`/api/admin/${adminToken}/export?day=today`}
                download
                className="rounded-md px-3 py-2 hover:bg-border-soft"
              >
                Today&apos;s orders (CSV)
              </a>
              <a
                href={`/api/admin/${adminToken}/export`}
                download
                className="rounded-md px-3 py-2 hover:bg-border-soft"
              >
                All orders (CSV)
              </a>
            </div>
          </details>
        </div>
      </header>

      <div className="grid flex-1 grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Orders board */}
        <section className="flex flex-col gap-4">
          <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
            <OrderColumn title="New" count={newOrders.length} emptyText="No new orders">
              {newOrders.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  minutes={minutesSince(order.created_at, now)}
                  primary={{ label: "Start preparing", onClick: () => setOrderStatus(order, "preparing") }}
                />
              ))}
            </OrderColumn>
            <OrderColumn title="Preparing" count={preparingOrders.length} emptyText="Nothing in progress">
              {preparingOrders.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  minutes={minutesSince(order.created_at, now)}
                  primary={{ label: "Mark served", onClick: () => setOrderStatus(order, "served") }}
                  secondary={{ label: "Back to new", onClick: () => setOrderStatus(order, "pending") }}
                />
              ))}
            </OrderColumn>
          </div>

          {servedOrders.length > 0 && (
            <details className="rounded-xl border border-border bg-white/60 px-4 py-3">
              <summary className="cursor-pointer text-base font-medium text-muted">
                Served ({servedOrders.length})
              </summary>
              <ul className="mt-3 flex flex-col divide-y divide-border-soft">
                {servedOrders.map((order) => (
                  <li key={order.id} className="flex items-center justify-between gap-4 py-2">
                    <div className="min-w-0">
                      <span className="font-medium">{order.guest_name}</span>{" "}
                      <span className="text-sm text-muted">
                        {order.order_items
                          .map((oi) => `${oi.quantity}× ${oi.item_name}${oi.option ? ` (${oi.option})` : ""}`)
                          .join(", ")}
                      </span>
                    </div>
                    <button
                      onClick={() => setOrderStatus(order, "preparing")}
                      className="shrink-0 rounded-md border border-border bg-white px-3 py-1 text-sm hover:bg-border-soft"
                    >
                      Undo
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        {/* Menu panel: big available / 86'd switches; editing tools behind "Edit menu". */}
        <aside className="flex flex-col gap-3 rounded-xl border border-border bg-white p-4 lg:sticky lg:top-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-semibold">
              Menu
              {soldOutCount > 0 && (
                <span className="ml-2 text-sm font-normal text-danger">{soldOutCount} 86&apos;d</span>
              )}
            </h2>
            <button
              onClick={() => {
                setManagingMenu((v) => !v);
                setEditingItemId(null);
              }}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                managingMenu ? "bg-accent text-accent-foreground" : "border border-border hover:bg-border-soft"
              }`}
            >
              {managingMenu ? "Done" : "Edit menu"}
            </button>
          </div>

          {managingMenu && <MenuLoader adminToken={adminToken} currentItems={items} onLoaded={loadSnapshot} />}

          {items.length === 0 && <p className="text-sm text-muted">No items yet. Use Edit menu to add some.</p>}

          {categories.map((category) => (
            <div key={category} className="flex flex-col gap-1.5">
              <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{category}</h3>
              {items
                .filter((i) => (i.category || "Menu") === category)
                .map((item) =>
                  managingMenu && editingItemId === item.id ? (
                    <div key={item.id} className="flex flex-col gap-2 rounded-lg border border-accent bg-background p-3">
                      <input
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && saveEditItem(item)}
                        autoFocus
                        aria-label="Name"
                        className="rounded-md border border-border bg-white px-2 py-1.5 text-base"
                      />
                      <div className="flex gap-2">
                        <input
                          value={editCategory}
                          onChange={(e) => setEditCategory(e.target.value)}
                          onKeyDown={(e) => e.key === "Enter" && saveEditItem(item)}
                          placeholder="Category"
                          aria-label="Category"
                          className="w-1/2 rounded-md border border-border bg-white px-2 py-1.5 text-sm"
                        />
                        <input
                          value={editOptions}
                          onChange={(e) => setEditOptions(e.target.value)}
                          onKeyDown={(e) => e.key === "Enter" && saveEditItem(item)}
                          placeholder="Options: iced, hot"
                          aria-label="Options"
                          className="w-1/2 rounded-md border border-border bg-white px-2 py-1.5 text-sm"
                        />
                      </div>
                      {editError && <p className="text-xs text-danger">{editError}</p>}
                      {confirmingDelete ? (
                        <div className="flex items-center gap-2 rounded-md bg-danger/10 px-2 py-1.5 text-sm">
                          <span className="flex-1 text-danger">Delete {item.name}?</span>
                          <button
                            onClick={() => deleteItem(item)}
                            className="rounded-md bg-danger px-3 py-1.5 font-medium whitespace-nowrap text-white hover:bg-danger-hover"
                          >
                            Yes, delete
                          </button>
                          <button
                            onClick={() => setConfirmingDelete(false)}
                            className="rounded-md px-2 py-1.5 text-muted hover:bg-border-soft"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 text-sm">
                          <button
                            onClick={() => saveEditItem(item)}
                            disabled={savingEdit}
                            className="rounded-md bg-accent px-3 py-1.5 font-medium text-accent-foreground hover:bg-accent-hover disabled:opacity-60"
                          >
                            {savingEdit ? "Saving..." : "Save"}
                          </button>
                          <button
                            onClick={() => setEditingItemId(null)}
                            className="rounded-md px-3 py-1.5 text-muted hover:bg-border-soft"
                          >
                            Cancel
                          </button>
                          <span className="flex-1" />
                          <button
                            onClick={() => setConfirmingDelete(true)}
                            className="rounded-md px-3 py-1.5 text-danger hover:bg-border-soft"
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 ${
                        item.is_available ? "border-border-soft" : "border-danger/30 bg-danger/5"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className={`font-medium ${item.is_available ? "" : "text-muted line-through"}`}>
                          {item.name}
                        </p>
                        {item.options.length > 0 && (
                          <p className="text-xs text-muted">{item.options.join(" | ")}</p>
                        )}
                      </div>
                      {managingMenu ? (
                        <button
                          onClick={() => startEditItem(item)}
                          className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-border-soft"
                        >
                          Edit
                        </button>
                      ) : (
                        <AvailabilitySwitch
                          name={item.name}
                          available={item.is_available}
                          onChange={(available) => setAvailability(item, available)}
                        />
                      )}
                    </div>
                  )
                )}
            </div>
          ))}

          {managingMenu && (
            <form onSubmit={handleAddItem} className="flex gap-2 border-t border-border-soft pt-3">
              <input
                value={newItemName}
                onChange={(e) => setNewItemName(e.target.value)}
                placeholder="New item"
                className="min-w-0 flex-1 rounded-md border border-border bg-white px-2 py-1.5 text-base"
              />
              <input
                value={newItemCategory}
                onChange={(e) => setNewItemCategory(e.target.value)}
                placeholder="Category"
                className="w-24 rounded-md border border-border bg-white px-2 py-1.5 text-base"
              />
              <button
                type="submit"
                disabled={addingItem || !newItemName.trim()}
                className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-foreground hover:bg-accent-hover disabled:opacity-50"
              >
                Add
              </button>
            </form>
          )}
        </aside>
      </div>
    </main>
  );
}

function OrderColumn({
  title,
  count,
  emptyText,
  children,
}: {
  title: string;
  count: number;
  emptyText: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-border-soft/60 p-3">
      <h2 className="flex items-center gap-2 px-1 text-xl font-semibold">
        {title}
        <span className="rounded-full bg-white px-2.5 py-0.5 text-base font-medium text-muted">{count}</span>
      </h2>
      {count === 0 ? <p className="px-1 py-6 text-center text-muted">{emptyText}</p> : children}
    </div>
  );
}

function OrderCard({
  order,
  minutes,
  primary,
  secondary,
}: {
  order: Order;
  minutes: number;
  primary: { label: string; onClick: () => void };
  secondary?: { label: string; onClick: () => void };
}) {
  const late = minutes >= LATE_AFTER_MINUTES;

  return (
    <div
      className={`flex flex-col gap-3 rounded-xl border-2 bg-white p-4 shadow-sm ${
        order.status === "pending" ? "border-accent" : "border-border"
      }`}
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="truncate text-2xl font-semibold">{order.guest_name}</p>
        <span className={`shrink-0 text-sm font-medium ${late ? "text-danger" : "text-muted"}`}>
          {waitLabel(minutes)}
        </span>
      </div>
      <ul className="flex flex-col gap-1 text-lg">
        {order.order_items.map((oi) => (
          <li key={oi.id} className="flex items-center gap-2">
            <span className="w-8 shrink-0 font-semibold">{oi.quantity}&times;</span>
            <span>{oi.item_name}</span>
            {oi.option && (
              <span className="rounded-full bg-border-soft px-2 py-0.5 text-xs font-semibold tracking-wide uppercase">
                {oi.option}
              </span>
            )}
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2">
        <button
          onClick={primary.onClick}
          className={`h-12 flex-1 rounded-lg text-lg font-semibold transition-transform active:scale-[0.98] ${
            order.status === "preparing"
              ? "bg-emerald-600 text-white hover:bg-emerald-700"
              : "bg-accent text-accent-foreground hover:bg-accent-hover"
          }`}
        >
          {primary.label}
        </button>
        {secondary && (
          <button
            onClick={secondary.onClick}
            className="h-12 rounded-lg border border-border px-3 text-sm text-muted hover:bg-border-soft"
          >
            {secondary.label}
          </button>
        )}
      </div>
    </div>
  );
}

function AvailabilitySwitch({
  name,
  available,
  onChange,
}: {
  name: string;
  available: boolean;
  onChange: (available: boolean) => void;
}) {
  return (
    <button
      role="switch"
      aria-checked={available}
      aria-label={`${name} available`}
      onClick={() => onChange(!available)}
      className="flex shrink-0 items-center gap-2"
    >
      <span className={`w-16 text-right text-sm font-medium ${available ? "text-emerald-700" : "text-danger"}`}>
        {available ? "Available" : "86'd"}
      </span>
      <span
        className={`relative h-8 w-14 rounded-full transition-colors ${available ? "bg-emerald-500" : "bg-border"}`}
      >
        <span
          className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${
            available ? "left-7" : "left-1"
          }`}
        />
      </span>
    </button>
  );
}
