import type { Metadata, Viewport } from "next";

// Kiosk settings for the shared ordering iPad: no pinch/double-tap zoom, and
// full-screen (no Safari bars) when opened from an "Add to Home Screen" icon.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#fff6e9",
};

export const metadata: Metadata = {
  title: "Order",
  appleWebApp: {
    capable: true,
    title: "Order",
    statusBarStyle: "default",
  },
};

export default function KioskLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-1 flex-col touch-manipulation select-none [&_input]:select-text">{children}</div>;
}
