import "server-only";
import os from "os";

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
