import "server-only";
import os from "os";

// True when the dashboard was opened on the laptop itself or over home Wi-Fi
// (localhost, a ".local" name, or a private IP), i.e. the app is running on
// this network rather than on a hosted domain like Railway's.
export function isLocalNetworkHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "::1" || host.endsWith(".local")) return true;
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

// Addresses other devices on the same Wi-Fi (the iPad) can use to reach this
// computer. The ".local" name keeps working when the router hands out a new IP.
export function lanBaseUrls(port: string): string[] {
  const urls: string[] = [];
  const hostname = os.hostname();
  if (hostname && hostname !== "localhost") {
    urls.push(`http://${hostname.endsWith(".local") ? hostname : `${hostname}.local`}:${port}`);
  }
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === "IPv4" && !address.internal) urls.push(`http://${address.address}:${port}`);
    }
  }
  return urls;
}
