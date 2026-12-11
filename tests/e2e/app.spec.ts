import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("sidebar collapse persists and navigation stays accessible on desktop and mobile", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("tranova-language", "en"));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  await expect(page.locator(".sidebar")).toHaveClass(/sidebar-collapsed/);
  await expect(page.locator(".sidebar-nav button span").first()).toBeHidden();
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await expect(page.locator(".files-page")).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Expand sidebar", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.locator(".sidebar-nav button span").first()).toBeVisible();
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await expect(page.locator(".files-page")).toBeVisible();
  await expect(page.locator(".mobile-overlay")).toHaveCount(0);
});

test("translation logs have separate tabs and file conversations are grouped by job", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("tranova-language", "en"));
  await page.route("**/api/bootstrap", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.settings.loggingEnabled = true;
    await route.fulfill({ json: data });
  });
  const conversation = { timestamp: "1700000000000", operation: "translation", provider: "Test", model: "Test", durationMs: 1, success: true, response: "Translation" };
  await page.route("**/api/logs?*", async (route) => {
    const kind = new URL(route.request().url()).searchParams.get("kind");
    const items = kind === "text" ? [{ ...conversation, id: "text", request: "Text request" }] : kind === "file" ? [
      { ...conversation, id: "retry", jobId: "job-1", filename: "same.md", request: "Retry request" },
      { ...conversation, id: "second", jobId: "job-2", filename: "same.md", request: "Second job request" },
      { ...conversation, id: "first", jobId: "job-1", filename: "same.md", request: "First request" },
    ] : [];
    await route.fulfill({ json: { items, page: 1, pageSize: 20, total: kind === "file" ? 2 : items.length, totalPages: 1 } });
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Logs", exact: true }).click();
  await page.getByRole("tab", { name: "Text translation logs" }).click();
  await expect(page.getByText("Text request", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "File translation logs" }).click();
  await expect(page.locator(".file-log-group")).toHaveCount(2);
  const first = page.locator(".file-log-group").filter({ hasText: "job-1" });
  await first.locator("summary").click();
  await expect(first.locator(".conversation-row")).toHaveCount(2);
  await expect(first).toContainText("Retry request");
  await expect(first).toContainText("First request");
  await expect(page.getByText("Text request", { exact: true })).toHaveCount(0);
  await expect(page.locator(".pagination")).toContainText("2 jobs");
});

for (const viewport of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test(`${viewport.name} application shell renders without overflow`, async ({ page }) => {
    const browserErrors: string[] = [];
    page.on("pageerror", (error) => browserErrors.push(error.message));
    await page.setViewportSize(viewport);
    await page.goto("/", { waitUntil: "domcontentloaded" });

    await expect(page.getByRole("region", { name: "Translate text", exact: true })).toBeVisible();
    await expect(page.locator(".translate-page .page-heading")).toHaveCount(0);
    await expect(page.locator(".app-shell")).toBeVisible();
    await expect(page).toHaveTitle("PromLex");
    await expect(page.locator(".brand-row strong")).toHaveText("PromLex");
    await expect.poll(() => page.locator(".brand-mark").evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
    await expect(page).toHaveScreenshot(`${viewport.name}.png`, { animations: "disabled", fullPage: false });
    expect(browserErrors).toEqual([]);

    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
      shell: document.querySelector(".app-shell")?.getBoundingClientRect().toJSON(),
    }));
    expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
    expect(dimensions.shell?.width).toBeGreaterThanOrEqual(viewport.width - 1);
  });
}

test("Simplified Chinese interface localizes the primary workflow", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("tranova-language", "zh-CN"));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("region", { name: "文本翻译", exact: true })).toBeVisible();
  await expect(page.locator(".sidebar-nav")).toContainText("文件翻译");
  await expect(page.locator(".brand-row")).toContainText("AI 翻译工作台");
  await expect(page.locator(".brand-row strong")).toHaveText("语锚 · PromLex");
  await expect(page).toHaveTitle("语锚 · PromLex");
});

test("language options use native names and stay visible while typing", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("tranova-language", "en"));
  await page.goto("/", { waitUntil: "domcontentloaded" });

  await expect(page.getByRole("combobox", { name: "Source language", exact: true })).toHaveCount(0);
  const targetLanguage = page.getByRole("combobox", { name: "Target language" });
  await expect(targetLanguage).toHaveValue("简体中文");
  await targetLanguage.click();
  await targetLanguage.locator("..").getByRole("option", { name: "繁體中文 zh-TW" }).click();
  await expect(targetLanguage).toHaveValue("繁體中文");

  await targetLanguage.fill("custom language");
  const options = targetLanguage.locator("..").getByRole("option");
  await expect(options).toHaveCount(12);
  await expect(options).toContainText(["English", "简体中文", "繁體中文", "日本語", "한국어", "Français", "Deutsch", "Español", "Русский", "العربية", "tlhIngan Hol", "吙煋呅"]);
  await expect(page.locator(".translate-page .language-custom-hint")).toHaveText("You can also enter any language directly.");
});

test("provider text endpoint is independent of the model", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("tranova-language", "en"));
  await page.goto("/");
  await page.getByRole("button", { name: "AI providers" }).click();
  await page.getByRole("button", { name: "Add provider" }).click();
  const endpoint = page.getByRole("combobox", { name: "Text endpoint", exact: true });
  await expect(endpoint).toHaveValue("/responses");
  await endpoint.selectOption("/chat/completions");
  await expect(page.getByRole("combobox", { name: /^Reasoning parser/ })).toHaveCount(0);
  await page.getByRole("combobox", { name: /^Model/ }).fill("Intern-S2");
  await expect(endpoint).toHaveValue("/chat/completions");
  await endpoint.selectOption("/responses");
  await expect(page.getByRole("combobox", { name: /^Reasoning parser/ })).toHaveCount(0);
});

test("provider enabled checkbox has a visible label", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("tranova-language", "en"));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "AI providers" }).click();
  await page.getByRole("button", { name: "Add provider" }).click();

  const enabled = page.getByRole("checkbox", { name: "Enabled", exact: true });
  await expect(page.getByText("Enabled", { exact: true })).toBeVisible();
  await expect(enabled).toBeChecked();
});

test("text and file translation show language, provider and glossary controls", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("tranova-language", "en"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Prompts", exact: true })).toHaveCount(0);
  const checkOptions = async (section: string) => {
    const options = page.locator(`${section} .translation-options`);
    await expect(options.getByRole("combobox")).toHaveCount(2);
    await expect(options.getByRole("combobox", { name: "Target language" })).toBeVisible();
    await expect(options.getByRole("combobox", { name: "AI provider" })).toBeVisible();
    await expect(options.getByRole("group", { name: "Glossaries" })).toBeVisible();
    await expect(options.getByText("Translation instructions", { exact: true })).toHaveCount(0);
  };
  await checkOptions(".translate-page");
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await checkOptions(".files-page");
  await expect(page.locator(".files-page .page-heading")).toHaveCount(0);
  await expect(page.locator(".files-page").getByRole("combobox", { name: "Source language" })).toHaveCount(0);
});

test("wide windows give the editors the full available workspace", async ({ page }) => {
  await page.setViewportSize({ width: 2300, height: 900 });
  await page.goto("/");
  const grid = await page.locator(".editor-grid").boundingBox();
  const column = await page.locator(".main-column").boundingBox();
  expect(grid!.width).toBeGreaterThan(column!.width - 40);
  expect(grid!.height).toBeGreaterThan(650);
});

test("About shows the installed version, GitHub links and update status", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("tranova-language", "en"));
  let checks = 0;
  await page.route("**/api/release", (route) => {
    checks += 1;
    return route.fulfill({ json: { latestVersion: "9.10.0", updateAvailable: checks === 1 } });
  });
  await page.goto("/");
  const version = await page.locator(".sidebar-version").textContent();
  expect(version).toMatch(/^v\d+\.\d+\.\d+/);
  expect(checks).toBe(0);
  await page.getByRole("button", { name: "About", exact: true }).click();
  const about = page.getByRole("region", { name: "About", exact: true });
  await expect(about).toContainText(version!);
  await expect(about).toContainText("Copyright © LIU Jinchen");
  await expect(about.getByRole("link", { name: "Project homepage on GitHub" })).toHaveAttribute("href", "https://github.com/jks-liu/PromLex");
  await expect(about.getByRole("link", { name: "GitHub releases" })).toHaveAttribute("href", "https://github.com/jks-liu/PromLex/releases");
  await expect(about.getByRole("status")).toHaveText("Version v9.10.0 is available");
  await about.getByRole("button", { name: "Check for updates" }).click();
  await expect(about.getByRole("status")).toHaveText("You’re up to date");
});

test("configuration and provider backups round-trip with optional API keys", async ({ page, request }) => {
  const original = await (await request.get("/api/bootstrap")).json();
  const provider = { id: "backup-test", name: "Backup provider", model: "test", baseUrl: "http://127.0.0.1:1/v1", apiKey: "example-key" };
  const upload = (name: string, data: unknown) => page.getByLabel(name, { exact: true }).setInputFiles({
    name: "backup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)),
  });
  const exportJson = async (name: string, includeKeys = false) => {
    await page.getByRole("button", { name, exact: true }).click();
    const dialog = page.getByRole("dialog", { name, exact: true });
    const keys = dialog.getByRole("checkbox", { name: "Include API keys in plain text" });
    await expect(keys).not.toBeChecked();
    if (includeKeys) await keys.check();
    const download = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Export", exact: true }).click();
    return JSON.parse(await readFile((await (await download).path())!, "utf8"));
  };
  try {
    await page.addInitScript(() => localStorage.setItem("tranova-language", "en"));
    await page.goto("/");
    await page.getByRole("button", { name: "AI providers", exact: true }).click();
    await upload("Import AI providers", [provider]);
    await expect(page.locator(".provider-item").getByText("Backup provider", { exact: true })).toBeVisible();
    expect((await exportJson("Export AI providers")).providers.find((item: { id: string }) => item.id === provider.id)).not.toHaveProperty("apiKey");
    expect((await exportJson("Export AI providers", true)).providers.find((item: { id: string }) => item.id === provider.id).apiKey).toBe(provider.apiKey);

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const configuration = await exportJson("Export configuration");
    expect(Object.keys(configuration).sort()).toEqual(["glossaries", "providers", "settings"]);
    configuration.settings.aiTimeoutSeconds = 93;
    const invalid = await request.post("/api/import/configuration", {
      data: { ...configuration, providers: [...configuration.providers, { ...provider, id: "invalid-backup-test", baseUrl: "invalid" }] },
    });
    expect(invalid.status()).toBe(400);
    expect((await (await request.get("/api/bootstrap")).json()).settings.aiTimeoutSeconds).toBe(original.settings.aiTimeoutSeconds);
    await upload("Import configuration", {
      ...configuration,
      prompts: [{ id: "legacy", name: "Legacy prompt", content: "Custom instructions", updatedAt: "" }],
    });
    await expect(page.getByRole("status")).toHaveText("Import complete");
    const restored = await (await request.get("/api/bootstrap")).json();
    expect(restored).not.toHaveProperty("prompts");
    expect(restored.settings.aiTimeoutSeconds).toBe(93);
    expect(restored.providers.find((item: { id: string }) => item.id === provider.id).apiKey).toBe(provider.apiKey);
  } finally {
    await request.put("/api/settings", { data: original.settings });
    await request.delete(`/api/providers/${provider.id}`);
  }
});


test("translation action sits beside the source label", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const button = page.locator(".translate-page .source-header button");
  const label = page.locator(".translate-page .source-header strong");
  await expect(button).toBeVisible();
  const actionBox = await button.boundingBox();
  const labelBox = await label.boundingBox();
  expect(actionBox!.x).toBeGreaterThan(labelBox!.x + labelBox!.width);
  expect(Math.abs(actionBox!.y + actionBox!.height / 2 - labelBox!.y - labelBox!.height / 2)).toBeLessThan(2);
});

test("browser save as allows renaming the translated download", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("tranova-language", "en");
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined, configurable: true });
  });
  await page.route("**/api/file-jobs", (route) => route.fulfill({ json: [{
    id: "save-as", filename: "source.txt", resultFilename: "source-translated.txt",
    state: "completed", stage: "completed", outputMode: "translated", failedBatches: [],
    totalSegments: 1, translatedSegments: 1, totalBatches: 1, completedBatches: 1,
    failedSegments: 0, skippedSegments: 0,
  }] }));
  await page.route("**/api/file-jobs/save-as/download", (route) => route.fulfill({ body: "Translated content", contentType: "text/plain" }));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Files", exact: true }).click();
  page.once("dialog", (dialog) => dialog.accept("renamed.txt"));
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save as…", exact: true }).click();
  expect((await download).suggestedFilename()).toBe("renamed.txt");
});


test("PDF layout warning keeps the completed download available", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("tranova-language", "en"));
  await page.route("**/api/file-jobs", (route) => route.fulfill({ json: [{
    id: "pdf-overflow", filename: "source.pdf", resultFilename: "source-translated.pdf",
    state: "completed", stage: "completed", outputMode: "translated", failedBatches: [],
    totalSegments: 2, translatedSegments: 2, totalBatches: 1, completedBatches: 1,
    failedSegments: 0, skippedSegments: 0, preservedPdfPages: [1, 3],
  }] }));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("PDF pages 1, 3");
  await expect(page.getByRole("button", { name: "Download translation", exact: true })).toBeEnabled();
  await expect(page.getByText("Completed", { exact: true }).first()).toBeVisible();
});
