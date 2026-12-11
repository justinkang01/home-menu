"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Image from "next/image";

type PublicMenuItem = {
  id: string;
  name: string;
  category: string | null;
  description: string | null;
  is_available: boolean;
  sort_order: number;
};

type Step = "menu" | "name" | "done";

const RESET_SECONDS = 6;
const MAX_QUANTITY = 20;
const MENU_REFRESH_MS = 30_000;

// Kiosk-style ordering page, meant to stay open on a shared iPad at the counter.
// Flow: pick items -> enter name -> confirmation -> back to the menu after 6s.
export default function KioskMenuPage() {
  const { guestSlug } = useParams<{ guestSlug: string }>();

  const [menuName, setMenuName] = useState("");
  const [items, setItems] = useState<PublicMenuItem[]>([]);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);

  const [step, setStep] = useState<Step>("menu");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [name, setName] = useState("");
  const [placingOrder, setPlacingOrder] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [confirmedName, setConfirmedName] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(RESET_SECONDS);

  const loadMenu = useCallback(async () => {
    try {
      const res = await fetch(`/api/menu/${guestSlug}`, { cache: "no-store" });
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setMenuName(data.menu.name);
      setItems(data.items);
      // Drop anything from the cart that was 86'd since the last load.
      const availableIds = new Set((data.items as PublicMenuItem[]).map((i) => i.id));
      setCart((prev) =>
        Object.fromEntries(Object.entries(prev).filter(([id]) => availableIds.has(id)))
      );
    } finally {
      setLoading(false);
    }
  }, [guestSlug]);

  useEffect(() => {
    loadMenu();
  }, [loadMenu]);

  // Keep an idle iPad in sync when the host loads a new menu or 86's an item.
  useEffect(() => {
    if (step !== "menu") return;
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") loadMenu();
    }, MENU_REFRESH_MS);
    return () => clearInterval(interval);
  }, [step, loadMenu]);

  const resetForNextGuest = useCallback(() => {
    setCart({});
    setName("");
    setConfirmedName("");
    setOrderError(null);
    setStep("menu");
    loadMenu(); // pick up any items the host added or 86'd
  }, [loadMenu]);

  // After an order goes through, count down and return to the menu.
  useEffect(() => {
    if (step !== "done") return;
    if (secondsLeft <= 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- countdown finished
      resetForNextGuest();
      return;
    }
    const timer = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [step, secondsLeft, resetForNextGuest]);

  function updateCartQuantity(itemId: string, delta: number) {
    setCart((prev) => {
      const next = Math.min(MAX_QUANTITY, Math.max(0, (prev[itemId] ?? 0) + delta));
      const updated = { ...prev, [itemId]: next };
      if (next === 0) delete updated[itemId];
      return updated;
    });
  }

  const cartLines = useMemo(
    () =>
      items
        .filter((item) => (cart[item.id] ?? 0) > 0)
        .map((item) => ({ item, quantity: cart[item.id] })),
    [items, cart]
  );
  const cartCount = cartLines.reduce((sum, line) => sum + line.quantity, 0);

  async function placeOrder(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (placingOrder || cartCount === 0) return;
    if (!trimmedName) {
      setOrderError("Please enter your name.");
      return;
    }

    setPlacingOrder(true);
    setOrderError(null);
    try {
      const res = await fetch(`/api/menu/${guestSlug}/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          items: cartLines.map(({ item, quantity }) => ({ menu_item_id: item.id, quantity })),
        }),
      });

      if (!res.ok) {
        setOrderError("Something went wrong placing your order. Please try again.");
        return;
      }

      setConfirmedName(trimmedName);
      setSecondsLeft(RESET_SECONDS);
      setStep("done");
    } catch {
      setOrderError("Couldn't reach the server. Check the Wi-Fi and try again.");
    } finally {
      setPlacingOrder(false);
    }
  }

  if (loading) {
    return (
      <main className="flex flex-1 items-center justify-center px-6">
        <p className="text-lg text-muted">Loading menu...</p>
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
        <h1 className="text-2xl font-semibold">Menu not found</h1>
        <p className="text-base text-muted">Double check the link for this iPad.</p>
      </main>
    );
  }

  if (step === "done") {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-6 px-6 text-center">
        <div className="flex h-24 w-24 items-center justify-center rounded-full bg-accent text-5xl text-accent-foreground">
          &#10003;
        </div>
        <div className="flex flex-col gap-2">
          <h1 className="text-4xl font-semibold">Thanks, {confirmedName}!</h1>
          <p className="text-xl text-muted">Your order is in. We&apos;ll call your name when it&apos;s ready.</p>
        </div>
        <p className="text-base text-muted">Back to the menu in {secondsLeft}s</p>
        <button
          onClick={resetForNextGuest}
          className="rounded-xl border border-border bg-white px-6 py-3 text-lg font-medium active:bg-border-soft"
        >
          Start a new order
        </button>
      </main>
    );
  }

  const categories = Array.from(new Set(items.map((i) => i.category || "Menu")));

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-8 pt-10 pb-36">
      <header className="flex flex-col gap-3">
        <h1>
          <Image
            src="/cafe-205-logo.svg"
            alt={menuName || "cafe 205"}
            width={96}
            height={91}
            preload
            className="h-24 w-auto"
          />
        </h1>
        <p className="text-lg text-muted">Tap what you&apos;d like, then place your order.</p>
      </header>

      <section className="flex flex-col gap-8">
        {categories.map((category) => (
          <div key={category} className="flex flex-col gap-3">
            <h2 className="text-base font-semibold tracking-wide text-muted uppercase">
              {category}
            </h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {items
                .filter((i) => (i.category || "Menu") === category)
                .map((item) => {
                  const quantity = cart[item.id] ?? 0;
                  return (
                    <div
                      key={item.id}
                      className={`flex min-h-24 items-center justify-between gap-3 rounded-xl border-2 bg-white px-5 py-4 transition-colors ${
                        quantity > 0 ? "border-accent" : "border-border"
                      }`}
                    >
                      <button
                        onClick={() => updateCartQuantity(item.id, 1)}
                        className="min-w-0 flex-1 self-stretch text-left"
                      >
                        <p className="text-xl font-medium">{item.name}</p>
                        {item.description && (
                          <p className="mt-1 text-base text-muted">{item.description}</p>
                        )}
                      </button>
                      <div className="flex shrink-0 items-center gap-3">
                        {quantity > 0 && (
                          <>
                            <button
                              onClick={() => updateCartQuantity(item.id, -1)}
                              aria-label={`Remove one ${item.name}`}
                              className="h-12 w-12 rounded-full border border-border bg-white text-2xl active:bg-border-soft"
                            >
                              &minus;
                            </button>
                            <span className="w-6 text-center text-xl font-semibold">{quantity}</span>
                          </>
                        )}
                        <button
                          onClick={() => updateCartQuantity(item.id, 1)}
                          aria-label={`Add one ${item.name}`}
                          className="h-12 w-12 rounded-full bg-accent text-2xl text-accent-foreground active:bg-accent-hover"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        ))}
        {items.length === 0 && (
          <p className="text-lg text-muted">Nothing on the menu right now.</p>
        )}
      </section>

      {cartCount > 0 && step === "menu" && (
        <div className="fixed inset-x-0 bottom-0 border-t border-border bg-white px-8 py-4">
          <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4">
            <span className="text-xl">
              {cartCount} {cartCount === 1 ? "item" : "items"}
            </span>
            <div className="flex items-center gap-3">
              <button
                onClick={() => setCart({})}
                className="rounded-xl px-5 py-3 text-lg text-muted active:bg-border-soft"
              >
                Clear
              </button>
              <button
                onClick={() => {
                  setOrderError(null);
                  setStep("name");
                }}
                className="rounded-xl bg-accent px-8 py-3 text-lg font-semibold text-accent-foreground active:bg-accent-hover"
              >
                Place order
              </button>
            </div>
          </div>
        </div>
      )}

      {step === "name" && (
        <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/40 px-6">
          <form
            onSubmit={placeOrder}
            className="flex w-full max-w-lg flex-col gap-5 rounded-2xl bg-background p-8 shadow-xl"
          >
            <h2 className="text-2xl font-semibold">Your order</h2>
            <ul className="flex flex-col gap-1 text-lg">
              {cartLines.map(({ item, quantity }) => (
                <li key={item.id} className="flex justify-between gap-4">
                  <span>{item.name}</span>
                  <span className="text-muted">&times;{quantity}</span>
                </li>
              ))}
            </ul>
            <label className="flex flex-col gap-2">
              <span className="text-lg font-medium">Name for the order</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                maxLength={40}
                autoFocus
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="words"
                spellCheck={false}
                enterKeyHint="send"
                className="rounded-xl border-2 border-border bg-white px-4 py-3 text-xl"
              />
            </label>
            {orderError && <p className="text-base text-danger">{orderError}</p>}
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setStep("menu")}
                className="flex-1 rounded-xl border border-border bg-white px-4 py-3 text-lg active:bg-border-soft"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={placingOrder || !name.trim()}
                className="flex-[2] rounded-xl bg-accent px-4 py-3 text-lg font-semibold text-accent-foreground active:bg-accent-hover disabled:opacity-50"
              >
                {placingOrder ? "Sending..." : "Send order"}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
