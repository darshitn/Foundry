import { chromium } from "playwright-core";

export function launchBrowser({headless = true} = {}) {
  const executablePath = process.env.BROWSER_PATH;
  if (executablePath) return chromium.launch({executablePath, headless});
  return chromium.launch({channel: process.platform === "win32" ? "msedge" : "chromium", headless});
}
