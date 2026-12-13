import assert from "node:assert/strict";
import { once } from "node:events";
import { launchBrowser } from "./launch-browser.mjs";
import { application } from "../server.mjs";
import { localStore } from "../lib/store.mjs";

// Browser-only fixtures at the API boundary. The switch never enters the app bundle.
const counts = { Demo: 3, Worst: 20, Empty: 0, One: 1, Large: 1000 };
const server = application({ store: localStore() });
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const inspect = process.argv.includes("--inspect");
const browser = await launchBrowser({headless:!inspect});
try {
  const page = await browser.newPage();
  await page.route("**/api/desk", async route => {
    const mode = new URL(page.url()).searchParams.get("fixture") || "Demo";
    const res = await route.fetch();
    const desk = await res.json();
    const longTitle = "LibraryArchiveInventory".repeat(4).slice(0, 80);
    desk.reports = Array.from({ length: counts[mode] }, (_, i) => ({
      id: "report-" + i, ref: String(i + 1).padStart(6, "0"), kind: "lost",
      title: mode === "Demo" ? "Black canvas backpack" : [longTitle, "USB", "ನೀಲಿ ಚೀಲ 🎒"][i % 3],
      state: i % 2 ? "recovered" : "open", attributes: i % 2 ? [] : ["canvas", "stitched"],
      when: "2026-12-10T05:00:00Z", imageStatus: "No photo", place: "Student centre",
    }));
    const pageNumber = Number(route.request().headers()["x-foundry-page"]?.split(":")[1] || 0);
    desk.totals.reports = desk.reports.length;
    desk.page.number = pageNumber;
    desk.reports = desk.reports.slice(pageNumber*40,pageNumber*40+40);
    await route.fulfill({ json: desk });
  });
  if (inspect) {
    await page.addInitScript((names) => document.addEventListener("DOMContentLoaded", () => {
      const select = document.createElement("select");
      select.setAttribute("aria-label", "QA layout fixture");
      for (const name of names) select.add(new Option(name, name));
      select.value = new URL(location.href).searchParams.get("fixture") || "Demo";
      select.onchange = () => location.assign("?fixture=" + select.value + "#reports");
      document.body.prepend(select);
    }), Object.keys(counts));
    await page.goto(origin + "/#reports");
    await page.waitForEvent("close", { timeout: 0 });
  } else {
    for (const [width, enlarged] of [[320, false], [390, true], [768, false], [1440, false]]) {
      await page.setViewportSize({ width, height: 850 });
      for (const [mode, count] of Object.entries(counts)) {
        await page.goto(origin + "/?fixture=" + mode + "#reports");
        // A user font-size override exercises wrapping without changing viewport width.
        if (enlarged) await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
        if (count) await page.locator(".row").last().waitFor({state:"attached"});
        else await page.getByText("No reports yet", {exact:true}).waitFor();
        assert.equal(await page.locator(".row").count(), Math.min(count, 40));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), mode + " at " + width);
        if (count) assert.ok(await page.locator(".row h2").first().evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        if (count > 40) {
          await page.getByRole("button", { name: "Next page" }).press("Enter");
          await page.getByRole("navigation", { name: "List pages" }).getByText("41–80 of 1000").waitFor();
          assert.equal(await page.locator(".row").count(), 40);
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        }
      }
      console.log("All five list fixtures passed at", width, "px");
    }
  }
} finally {
  await browser.close();
  server.close();
}
