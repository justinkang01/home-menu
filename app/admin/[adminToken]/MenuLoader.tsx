"use client";

import { useEffect, useRef, useState } from "react";
import type { MenuItem } from "@/lib/types";

type Preset = { id: string; name: string; itemCount: number; error?: string };

// What's waiting for the host to confirm: a preset from menu-presets/ or an uploaded file.
type Pending =
  | { kind: "preset"; id: string; label: string; itemCount: number }
  | { kind: "file"; menu: unknown; label: string; itemCount: number };

export function MenuLoader({
  adminToken,
  currentItems,
  onLoaded,
}: {
  adminToken: string;
  currentItems: MenuItem[];
  onLoaded: () => Promise<void>;
}) {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [selectedPreset, setSelectedPreset] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch(`/api/admin/${adminToken}/presets`)
      .then((res) => (res.ok ? res.json() : { presets: [] }))
      .then((data: { presets: Preset[] }) => {
        setPresets(data.presets);
        const firstValid = data.presets.find((p) => !p.error);
        if (firstValid) setSelectedPreset(firstValid.id);
      })
      .catch(() => setPresets([]));
  }, [adminToken]);

  function choosePreset() {
    const preset = presets.find((p) => p.id === selectedPreset);
    if (!preset || preset.error) return;
    setMessage(null);
    setPending({ kind: "preset", id: preset.id, label: preset.name, itemCount: preset.itemCount });
  }

  async function chooseFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow picking the same file again later
    if (!file) return;
    setMessage(null);
    try {
      const menu = JSON.parse(await file.text());
      const items = Array.isArray(menu) ? menu : menu?.items;
      if (!Array.isArray(items)) throw new Error();
      setPending({ kind: "file", menu, label: file.name, itemCount: items.length });
    } catch {
      setPending(null);
      setMessage({ text: `${file.name} isn't a valid menu JSON file.`, isError: true });
    }
  }

  async function confirmLoad() {
    if (!pending || loading) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/${adminToken}/load-menu`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pending.kind === "preset" ? { preset: pending.id } : { menu: pending.menu }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ text: data.error ?? "Couldn't load that menu.", isError: true });
        return;
      }
      setMessage({ text: `Loaded ${pending.label} (${data.itemCount} items).`, isError: false });
      setPending(null);
      await onLoaded();
    } finally {
      setLoading(false);
    }
  }

  function downloadCurrent() {
    const json = {
      name: "Current menu",
      items: currentItems.map((item) => ({
        name: item.name,
        ...(item.category ? { category: item.category } : {}),
        ...(item.description ? { description: item.description } : {}),
        ...(item.options.length > 0 ? { options: item.options } : {}),
        ...(item.is_available ? {} : { available: false }),
      })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(json, null, 2) + "\n"], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "menu.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-border-soft/50 px-3 py-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">Load a menu:</span>
        {presets.length > 0 ? (
          <>
            <select
              value={selectedPreset}
              onChange={(e) => setSelectedPreset(e.target.value)}
              className="rounded-md border border-border bg-white px-2 py-1"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id} disabled={!!p.error}>
                  {p.error ? `${p.id}.json (invalid: ${p.error})` : `${p.name} (${p.itemCount} items)`}
                </option>
              ))}
            </select>
            <button
              onClick={choosePreset}
              disabled={!selectedPreset}
              className="rounded-md bg-accent px-3 py-1 font-medium text-accent-foreground hover:bg-accent-hover disabled:opacity-50"
            >
              Load
            </button>
            <span className="text-muted">or</span>
          </>
        ) : null}
        <button
          onClick={() => fileInput.current?.click()}
          className="text-link hover:text-link-hover hover:underline"
        >
          Upload JSON file
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          onChange={chooseFile}
          className="hidden"
        />
      </div>
      <button
        onClick={downloadCurrent}
        className="self-start text-xs text-link hover:text-link-hover hover:underline"
      >
        Download current menu as JSON
      </button>

      {pending && (
        <div className="flex flex-col gap-2 rounded-md border border-border bg-white px-3 py-2 text-sm">
          <span>
            Replace all {currentItems.length} current items with <strong>{pending.label}</strong> ({pending.itemCount}{" "}
            items)? Past orders are kept.
          </span>
          <div className="flex items-center gap-3">
            <button
              onClick={confirmLoad}
              disabled={loading}
              className="rounded-md bg-danger px-3 py-1 font-medium text-white hover:bg-danger-hover disabled:opacity-50"
            >
              {loading ? "Loading..." : "Replace menu"}
            </button>
            <button onClick={() => setPending(null)} className="text-muted hover:text-foreground">
              Cancel
            </button>
          </div>
        </div>
      )}

      {message && <p className={`text-sm ${message.isError ? "text-danger" : "text-muted"}`}>{message.text}</p>}
    </div>
  );
}
