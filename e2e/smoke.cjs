/**
 * End-to-end check of the Life app against a running server with demo data (as if Duet planned today):
 *   LIFE_DATA_DIR=./data-demo pnpm --filter @life/server seed
 *   LIFE_APP_DIR=../app/dist LIFE_DATA_DIR=./data-demo pnpm --filter @life/server start
 *   node e2e/smoke.cjs http://localhost:8787          (SHOTS=<dir> to save iPhone screenshots)
 */
const { chromium, devices } = require("playwright");
const assert = (c, m) => {
  if (!c) throw new Error("FAIL: " + m);
  console.log("ok -", m);
};

(async () => {
  const base = process.argv[2] ?? "http://localhost:8787";
  const shots = process.env.SHOTS;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices["iPhone 15"], timezoneId: process.env.TZ_DEMO ?? "Australia/Melbourne" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  try {
    await page.goto(base + "/", { waitUntil: "networkidle" });
    const today = await (await page.request.get(base + "/api/today")).json();
    assert(today.planned, "today has Duet's plan");
    await page.getByText(today.note).waitFor({ timeout: 10000 });
    assert(true, "Duet's note for the day is shown");
    assert(await page.getByText("Planned by Duet").isVisible(), "Should-do section is labelled as Duet's plan");
    if (shots) await page.screenshot({ path: shots + "/today.png" });

    // Done + undo on a quick task.
    const target = today.could.find((i) => i.kind === "task");
    const row = page.getByText(target.title).last();
    await row.scrollIntoViewIfNeeded();
    const box = await row.boundingBox();
    let clicked = false;
    for (const c of await page.getByLabel("Mark done").all()) {
      const b = await c.boundingBox();
      if (b && Math.abs(b.y - box.y) < 40) {
        await c.click();
        clicked = true;
        break;
      }
    }
    assert(clicked, "tapped the done circle");
    await page.getByText(`Done: ${target.title}`).waitFor({ timeout: 5000 });
    let tasks = await (await page.request.get(base + "/api/tasks")).json();
    assert(tasks.find((t) => t.id === target.taskId).status === "done", "task is done on the server");
    await page.getByText("Undo", { exact: true }).click();
    await page.waitForTimeout(800);
    tasks = await (await page.request.get(base + "/api/tasks")).json();
    assert(tasks.find((t) => t.id === target.taskId).status === "todo", "undo restores it");

    // The action sheet offers Duet for thinking work.
    await page.getByText(today.should[0].title).last().click();
    assert(await page.getByText("Too big — ask Duet to break it down").isVisible(), "breakdown goes to Duet");
    await page.getByText("Details & steps").click();
    await page.waitForURL(/\/task\//);
    await page.getByText("left of").first().waitFor({ timeout: 5000 });
    assert(true, "task detail opens");

    await page.goto(base + "/projects", { waitUntil: "networkidle" });
    await page.getByText("Robot arm").waitFor({ timeout: 5000 });
    assert(true, "projects list");
    if (shots) await page.screenshot({ path: shots + "/projects.png" });

    await page.goto(base + "/inbox", { waitUntil: "networkidle" });
    await page.getByText("heater band wiring", { exact: false }).waitFor({ timeout: 5000 });
    assert(true, "team Discord message in the inbox");
    if (shots) await page.screenshot({ path: shots + "/inbox.png" });

    await page.goto(base + "/settings", { waitUntil: "networkidle" });
    await page.getByText(/\/mcp$/).first().waitFor({ timeout: 5000 });
    assert(true, "Settings shows the connector URL to paste into Duet");
    if (shots) await page.screenshot({ path: shots + "/settings.png", fullPage: false });

    assert(errors.length === 0, "no page errors " + JSON.stringify(errors));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
