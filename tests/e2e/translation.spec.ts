import { expect, test } from "@playwright/test";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

test("text tabs keep their drafts and continue a cancelled stream from the edited prefix", async ({ page, request }) => {
  const requests: { messages: { role: string; content: string }[]; reasoning_effort: string; chat_template_kwargs: { enable_thinking: boolean } }[] = [];
  let disconnected = false;
  let continuationDisconnected = false;
  const server = createServer((incoming, response) => {
    let body = "";
    incoming.on("data", (chunk) => { body += chunk.toString(); });
    incoming.on("end", () => {
      requests.push(JSON.parse(body));
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      const chunk = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
      if (requests.length === 1) {
        response.on("close", () => { disconnected = true; });
        response.write(chunk("Partial"));
      } else if (requests.length === 2) {
        response.on("close", () => { continuationDisconnected = true; });
        response.write(chunk("Edited") + chunk(" prefix continuation.") + "data: [DONE]\n\n");
      } else {
        response.end("data: [DONE]\n\n");
      }
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No mock address");
  const providerId = "text-tabs-e2e";
  try {
    expect((await request.put("/api/providers", { data: {
      id: providerId, name: "Text tabs", baseUrl: `http://127.0.0.1:${address.port}/v1`,
      model: "qwen3", reasoningParser: "qwen3", apiKey: "", proxyMode: "none", enabled: true,
      supportsImages: false, contextSize: 4096, maxSegments: 1, maxConcurrent: 1, textTranslationModel: false,
    } })).ok()).toBeTruthy();
    await page.addInitScript((id) => {
      localStorage.setItem("tranova-language", "en");
      localStorage.setItem("tranova-translate-options", JSON.stringify({
        providerId: id, targetLanguage: "en", promptId: "legacy", additionalPrompt: "Old instruction", reasoningEffort: "high",
      }));
    }, providerId);
    await page.goto("/");
    const textPage = page.getByRole("region", { name: "Translate text" });
    const source = textPage.getByRole("textbox", { name: "Source", exact: true });
    const result = textPage.getByRole("textbox", { name: "Translation", exact: true });
    await source.fill("Already in English. Another sentence.");
    await textPage.getByRole("button", { name: "Translate", exact: true }).click();
    await expect(result).toHaveValue("Partial");
    expect(requests[0].messages[0].content).toBe(
      "Translate faithfully to en(English). Keep the original tone, formatting, markup and line breaks. Use the glossary where relevant. Return only the translation.\n\nNo special terminology.",
    );
    expect(requests[0].reasoning_effort).toBe("none");
    expect(requests[0].chat_template_kwargs.enable_thinking).toBe(false);

    await textPage.getByRole("button", { name: "New tab", exact: true }).click();
    await expect(source).toHaveValue("");
    const target = textPage.getByRole("combobox", { name: "Target language", exact: true });
    await target.click();
    await textPage.getByRole("option", { name: "日本語 ja" }).click();
    await expect(textPage.getByRole("tab", { name: "日本語" })).toHaveAttribute("aria-selected", "true");
    await source.fill("Independent draft");
    await textPage.getByRole("button", { name: "Rename tab" }).click();
    await textPage.getByRole("textbox", { name: "Tab name" }).fill("Draft two");
    await textPage.getByRole("button", { name: "Save", exact: true }).click();

    await textPage.getByRole("tab", { name: "English", exact: true }).click();
    await textPage.getByRole("button", { name: "Cancel translation", exact: true }).click();
    await expect.poll(() => disconnected).toBe(true);
    await expect(result).toHaveValue("Partial");
    await result.fill("Edited prefix");
    await source.fill("Already in English. Another sentence. Added later.");
    const continueButton = textPage.getByRole("button", { name: "Continue translation", exact: true });
    await continueButton.click();
    await expect(result).toHaveValue("Edited prefix continuation.");
    await expect.poll(() => continuationDisconnected).toBe(true);
    expect(JSON.parse(requests[1].messages[1].content)).toEqual({
      source: "Already in English. Another sentence. Added later.",
      existingTranslation: "Edited prefix",
    });
    await continueButton.click();
    await expect.poll(() => requests.length).toBe(3);
    await expect(continueButton).toBeEnabled();
    await expect(result).toHaveValue("Edited prefix continuation.");
    await expect(textPage.getByRole("alert")).toHaveCount(0);
    await textPage.getByRole("tab", { name: "Draft two", exact: true }).click();
    await expect(source).toHaveValue("Independent draft");
  } finally {
    await request.delete(`/api/providers/${providerId}`);
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
});

test("file tabs keep separate selections and focus jobs submitted from each tab", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("tranova-language", "en"));
  await page.route("**/api/bootstrap", async (route) => {
    const data = await (await route.fetch()).json();
    data.providers = [{
      id: "file-tabs", name: "File tabs", model: "test", enabled: true, baseUrl: "http://127.0.0.1:1/v1",
      apiKey: "", proxyMode: "none", reasoningParser: "auto", supportsImages: false,
      contextSize: 4096, maxSegments: 1, maxConcurrent: 1, textTranslationModel: false,
    }];
    await route.fulfill({ json: data });
  });
  const jobs: { id: string; filename: string; state: string; stage: string; failedBatches: [] }[] = [];
  await page.route("**/api/file-jobs", (route) => route.fulfill({ json: jobs }));
  await page.route("**/api/file-jobs/file-2/cancel", (route) => {
    jobs[1] = { ...jobs[1], state: "cancelled", stage: "cancelled" };
    return route.fulfill({ json: jobs[1] });
  });
  await page.route("**/api/translate-file", async (route) => {
    const form = await new Response(new Uint8Array(route.request().postDataBuffer()!), {
      headers: { "Content-Type": route.request().headers()["content-type"] },
    }).formData();
    const filename = (form.get("file") as File).name;
    const job = { id: `file-${jobs.length + 1}`, filename, state: "queued", stage: "queued", failedBatches: [] as [] };
    jobs.push(job);
    await route.fulfill({ json: job });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Files", exact: true }).click();
  const files = page.getByRole("region", { name: "Translate files" });
  const selectFile = (name: string) => files.getByRole("tabpanel").locator("input[type=file]:not([multiple])")
    .setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(name) });
  await selectFile("first.txt");
  await files.getByRole("button", { name: "New tab" }).click();
  await files.getByRole("combobox", { name: "Target language" }).fill("French");
  await selectFile("second.txt");
  await files.getByRole("tab", { name: "简体中文" }).click();
  await expect(files.getByRole("tabpanel").locator(".drop-zone")).toContainText("first.txt");
  await files.getByRole("button", { name: "Translate file", exact: true }).click();
  await expect(files.locator(".file-job")).toContainText("first.txt");
  await files.getByRole("tab", { name: "French" }).click();
  await expect(files.getByRole("tabpanel").locator(".drop-zone")).toContainText("second.txt");
  await files.getByRole("button", { name: "Translate file", exact: true }).click();
  await expect(files.locator(".file-job")).toContainText("second.txt");
  await expect(files.locator(".file-job")).toHaveCount(1);
  await files.getByRole("button", { name: "Cancel translation", exact: true }).click();
  await expect(files.locator(".file-job")).toHaveClass(/cancelled/);
  await files.getByRole("button", { name: "Close tab" }).click();
  await expect(files.locator(".file-job")).toHaveCount(2);
});

test("semantic file translation keeps format separators and records the actual job in AI logs", async ({ request }) => {
  const received: string[] = [];
  const instructions: string[] = [];
  const efforts: string[] = [];
  const server = createServer((incoming, response) => {
    let body = "";
    incoming.on("data", (chunk) => { body += chunk.toString(); });
    incoming.on("end", () => {
      const payload = JSON.parse(body);
      const [system, user] = payload.messages;
      const text = user.content.replace(/^Text to translate:\n/, "");
      received.push(text);
      instructions.push(system.content);
      efforts.push(payload.reasoning_effort);
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ choices: [{ message: { content: text.replaceAll("Hello", "你好").replaceAll("World", "世界").replaceAll("Name", "名称").replaceAll("Value", "数值") } }] }));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No mock address");
  const providerId = "semantic-files-e2e";
  const originalSettings = (await (await request.get("/api/bootstrap")).json()).settings;
  try {
    expect((await request.put("/api/settings", { data: { ...originalSettings, loggingEnabled: true } })).ok()).toBeTruthy();
    expect((await request.put("/api/providers", { data: {
      id: providerId, name: "Semantic file test", baseUrl: `http://127.0.0.1:${address.port}/v1`,
      model: "qwen3", reasoningParser: "qwen3", apiKey: "", proxyMode: "none", enabled: true,
      supportsImages: false, contextSize: 4096, maxSegments: 1, maxConcurrent: 2, textTranslationModel: false,
    } })).ok()).toBeTruthy();
    const options = {
      providerId, sourceLanguage: "en", targetLanguage: "zh-CN", outputMode: "bilingual",
      promptId: "legacy", additionalPrompt: "Old instruction", reasoningEffort: "high",
    };
    const fixtures = [
      { name: "semantic.md", source: "# Hello\n\nHello\nWorld\n\n- Hello\n  - World\n\n| Name | Value |\n| --- | --- |\n| Hello | World |\n\n```txt\nHello code\n```\n", expected: ["# Hello\n\n---\n\n# 你好", "Hello\nWorld\n\n---\n\n你好\n世界", "- Hello\n  - World\n\n---\n\n- 你好\n  - 世界", "| Hello | World |\n\n---\n\n| 名称 | 数值 |", "```txt\nHello code\n```"] },
      { name: "semantic.html", source: "<p title='Hello'>Hello &amp; World</p><script>const x = 'Hello';</script>", expected: ["<p title=\"Hello\">Hello &amp; World<br>─────<br>你好 &amp; 世界</p>", "<script>const x = 'Hello';</script>"] },
      { name: "semantic.json", source: '{"message":"Hello"}', expected: ['"Hello | 你好"'] },
      { name: "semantic.csv", source: "Hello,World\n", expected: ["Hello | 你好,World | 世界"] },
      { name: "semantic.srt", source: "1\n00:00:01,000 --> 00:00:02,000\nHello\n", expected: ["00:00:01,000 --> 00:00:02,000\nHello\n—\n你好"] },
      { name: "semantic.txt", source: "Hello\n", expected: ["Hello\n-----\n你好"] },
    ];
    for (const fixture of fixtures) {
      const submitted = await request.post("/api/translate-file", { multipart: {
        file: { name: fixture.name, mimeType: "text/plain", buffer: Buffer.from(fixture.source) },
        options: JSON.stringify(options),
      } });
      expect(submitted.ok()).toBeTruthy();
      const job = await submitted.json();
      await expect.poll(async () => (await (await request.get(`/api/file-jobs/${job.id}`)).json()).state).toBe("completed");
      const output = (await (await request.get(`/api/file-jobs/${job.id}/download`)).body()).toString();
      for (const expected of fixture.expected) expect(output).toContain(expected);
      const logs = await (await request.get("/api/logs?kind=file&pageSize=100")).json();
      const jobLogs = logs.items.filter((entry: { jobId: string }) => entry.jobId === job.id);
      expect(jobLogs.length).toBeGreaterThan(0);
      expect(jobLogs.every((entry: { filename: string }) => entry.filename === fixture.name)).toBeTruthy();
      const textLogs = await (await request.get("/api/logs?kind=text&pageSize=100")).json();
      expect(textLogs.items.some((entry: { jobId?: string }) => entry.jobId === job.id)).toBeFalsy();
    }
    expect(received).toContain("Hello\nWorld");
    expect(received).toContain("- Hello\n  - World");
    expect(received.some((text) => text.includes("Hello code"))).toBeFalsy();
    expect(instructions.some((text) => text.includes("Preserve all Markdown syntax"))).toBe(true);
    const separator = "\n<split>&\n\n";
    for (const fixture of fixtures) {
      const submitted = await request.post("/api/translate-file", { multipart: {
        file: { name: fixture.name, mimeType: "text/plain", buffer: Buffer.from(fixture.source) },
        options: JSON.stringify({ ...options, bilingualSeparator: separator }),
      } });
      expect(submitted.ok()).toBeTruthy();
      const job = await submitted.json();
      await expect.poll(async () => (await (await request.get(`/api/file-jobs/${job.id}`)).json()).state).toBe("completed");
      const output = (await (await request.get(`/api/file-jobs/${job.id}/download`)).body()).toString();
      if (fixture.name.endsWith(".json")) expect(JSON.parse(output).message).toBe(`Hello${separator}你好`);
      else if (fixture.name.endsWith(".html")) expect(output).toContain("Hello &amp; World<br>&lt;split&gt;&amp;<br><br>你好 &amp; 世界");
      else if (fixture.name.endsWith(".md")) expect(output).toContain(`# Hello${separator}# 你好`);
      else expect(output).toContain(`Hello${separator}你好`);
    }
    expect((await request.post("/api/translate", { data: { ...options, text: "Hello text" } })).ok()).toBeTruthy();
    expect(instructions.every((text) => text.startsWith("Translate faithfully to zh-CN(简体中文).") && !text.includes("Old instruction"))).toBe(true);
    expect(new Set(efforts)).toEqual(new Set(["none"]));
    const textLogs = await (await request.get("/api/logs?kind=text&pageSize=100")).json();
    const textLog = textLogs.items.find((entry: { provider: string }) => entry.provider === "Semantic file test");
    expect(textLog.jobId).toBeNull();
  } finally {
    await request.put("/api/settings", { data: originalSettings });
    await request.delete(`/api/providers/${providerId}`);
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
});

test("custom separators accept Enter, persist and are submitted only for bilingual output", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("tranova-language", "en"));
  await page.route("**/api/bootstrap", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.providers = [{ id: "separator-ui", name: "Separator test", model: "test", enabled: true, baseUrl: "http://127.0.0.1:1/v1", apiKey: "", proxyMode: "none", reasoningParser: "auto", supportsImages: false, contextSize: 4096, maxSegments: 1, maxConcurrent: 1, textTranslationModel: false }];
    await route.fulfill({ json: data });
  });
  const submitted: Array<{ outputMode: string; bilingualSeparator?: string }> = [];
  await page.route("**/api/translate-file", async (route) => {
    const form = await new Response(new Uint8Array(route.request().postDataBuffer()!), { headers: { "Content-Type": route.request().headers()["content-type"] } }).formData();
    submitted.push(JSON.parse(String(form.get("options"))));
    await route.fulfill({ json: { id: "separator-ui", filename: "hello.txt", state: "queued", stage: "queued", outputMode: "bilingual", failedBatches: [], totalSegments: 0, translatedSegments: 0, totalBatches: 0, completedBatches: 0, skippedSegments: 0 } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await page.getByRole("combobox", { name: "Output format", exact: true }).selectOption("bilingual");
  await page.getByRole("checkbox", { name: "Use a custom separator" }).check();
  const input = page.getByRole("textbox", { name: "Original / translation separator" });
  await input.fill("\n译文：");
  await input.press("End");
  await input.press("Enter");
  await input.press("Enter");
  const separator = "\n译文：\n\n";
  await expect(input).toHaveValue(separator);
  await page.reload();
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await expect(input).toHaveValue(separator);
  const provider = page.getByRole("combobox", { name: "AI provider", exact: true });
  await provider.selectOption("separator-ui");
  await page.locator('.files-page input[type="file"]:not([webkitdirectory])').setInputFiles({ name: "hello.txt", mimeType: "text/plain", buffer: Buffer.from("Hello") });
  await page.getByRole("button", { name: "Translate file", exact: true }).click();
  await expect.poll(() => submitted.length).toBe(1);
  expect(submitted[0].bilingualSeparator).toBe(separator);
  await page.getByRole("combobox", { name: "Output format", exact: true }).selectOption("translated");
  await expect(input).toHaveCount(0);
  await page.locator('.files-page input[type="file"]:not([webkitdirectory])').setInputFiles({ name: "hello.txt", mimeType: "text/plain", buffer: Buffer.from("Hello") });
  await page.getByRole("button", { name: "Translate file", exact: true }).click();
  await expect.poll(() => submitted.length).toBe(2);
  expect(submitted[1].bilingualSeparator).toBeUndefined();
});

test("folder controls remain usable on narrow screens", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("tranova-language", "en"));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await expect(page.getByRole("button", { name: "Choose folder", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose output folder", exact: true })).toBeVisible();
  const dimensions = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
});

test("Markdown rendering is optional, safe and remembered", async ({ page }) => {
  const markdown = "# Heading\n\n**Bold**\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n<script>window.injected = true</script>\n\n[bad](javascript:alert(1))";
  await page.addInitScript(() => {
    localStorage.setItem("tranova-language", "en");
    localStorage.setItem("tranova-translate-options", JSON.stringify({ sourceLanguage: "en" }));
  });
  await page.route("**/api/bootstrap", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.providers = [{ id: "markdown", name: "Mock", enabled: true, model: "mock", baseUrl: "", reasoningParser: "auto", apiKey: "", proxyMode: "none", supportsImages: false, contextSize: 4096, maxSegments: 1, maxConcurrent: 1, textTranslationModel: false }];
    await route.fulfill({ json: data });
  });
  await page.route("**/api/translate-stream", (route) => {
    expect(route.request().postDataJSON().sourceLanguage).toBe("auto");
    return route.fulfill({
      contentType: "text/event-stream",
      body: `event: done\ndata: ${JSON.stringify({ result: { translatedText: markdown } })}\n\n`,
    });
  });
  await page.goto("/");
  await page.getByPlaceholder("Enter or paste text").fill("Hello");
  await page.locator(".translate-page").getByRole("button", { name: "Translate", exact: true }).click();
  const result = page.locator(".translation-result");
  await expect(result).toHaveText(markdown);
  await expect(result.locator("h1")).toHaveCount(0);
  const toggle = page.getByRole("checkbox", { name: "Render Markdown" });
  await toggle.check();
  await expect(result.getByRole("heading", { name: "Heading" })).toBeVisible();
  await expect(result.locator("strong")).toHaveText("Bold");
  await expect(result.locator("table")).toBeVisible();
  await expect(result.locator("script")).toHaveCount(0);
  await expect(result.locator('a[href^="javascript:"]')).toHaveCount(0);
  await page.reload();
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await page.reload();
  await expect(toggle).not.toBeChecked();
});

test("cancelled folder jobs expose finished files and resume without translating them again", async ({ request }) => {
  let firstRequests = 0;
  let slowRequests = 0;
  const server = createServer((incoming, response) => {
    let body = "";
    incoming.on("data", (chunk) => { body += chunk.toString(); });
    incoming.on("end", () => {
      if (body.includes("First file")) firstRequests += 1;
      if (body.includes("Slow file") && ++slowRequests === 1) return;
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ choices: [{ message: { content: "Translated content" } }] }));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No mock address");
  const providerId = "resume-e2e";
  try {
    expect((await request.put("/api/providers", { data: {
      id: providerId, name: "Resume test", baseUrl: `http://127.0.0.1:${address.port}/v1`,
      model: "qwen3", reasoningParser: "qwen3", apiKey: "", proxyMode: "none", enabled: true,
      supportsImages: false, contextSize: 4096, maxSegments: 1, maxConcurrent: 1, textTranslationModel: false,
    } })).ok()).toBeTruthy();
    const submit = async (resume?: Buffer) => {
      const form = new FormData();
      form.append("folderName", "resume");
      form.append("folderFile", new File(["First file"], "first.txt"), "nested/first.txt");
      form.append("folderFile", new File(["Slow file"], "slow.txt"), "nested/slow.txt");
      if (resume) form.append("resumeFile", new Blob([new Uint8Array(resume)]), "nested/first.txt");
      form.append("options", JSON.stringify({ providerId, sourceLanguage: "en", targetLanguage: "zh-CN", outputMode: "translated" }));
      const response = await request.post("/api/translate-file", { multipart: form });
      expect(response.ok()).toBeTruthy();
      return response.json();
    };
    const job = await submit();
    await expect.poll(async () => (await (await request.get(`/api/file-jobs/${job.id}`)).json()).completedFiles?.length).toBe(1);
    const processing = await (await request.get(`/api/file-jobs/${job.id}`)).json();
    expect(processing.state).toBe("processing");
    await expect.poll(() => slowRequests).toBe(1);
    const completed = await request.get(`/api/file-jobs/${job.id}/files/0`);
    expect(completed.ok()).toBeTruthy();
    const content = await completed.body();
    expect(content.toString()).toBe("Translated content");
    expect((await request.post(`/api/file-jobs/${job.id}/cancel`)).ok()).toBeTruthy();
    const resumedJob = await submit(content);
    await expect.poll(async () => (await (await request.get(`/api/file-jobs/${resumedJob.id}`)).json()).state).toBe("completed");
    const result = await (await request.get(`/api/file-jobs/${resumedJob.id}`)).json();
    expect(result.completedFiles).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: "nested/first.txt", resumed: true }),
      expect.objectContaining({ path: "nested/slow.txt", resumed: false }),
    ]));
    expect(firstRequests).toBe(1);
    expect(slowRequests).toBe(2);
    expect(result.resultFilename).toBe("resume-translated.7z");
  } finally {
    await request.delete(`/api/providers/${providerId}`);
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
});

test("RAR and browser folder translations return actual 7z archives", async ({ page, request }, testInfo) => {
  const server = createServer((incoming, response) => {
    incoming.resume();
    incoming.on("end", () => {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ choices: [{ message: { content: "Translated content" } }] }));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No mock address");
  const providerId = "archive-e2e";
  try {
    const saved = await request.put("/api/providers", { data: {
      id: providerId, name: "Archive test", baseUrl: `http://127.0.0.1:${address.port}/v1`,
      model: "qwen3", reasoningParser: "qwen3", apiKey: "", proxyMode: "none", enabled: true,
      supportsImages: false, contextSize: 4096, maxSegments: 1, maxConcurrent: 1, textTranslationModel: false,
    } });
    expect(saved.ok()).toBeTruthy();
    const options = { providerId, sourceLanguage: "en", targetLanguage: "zh-CN", outputMode: "translated" };
    const submitted = await request.post("/api/translate-file", { multipart: {
      file: { name: "notes.rar", mimeType: "application/vnd.rar", buffer: await readFile(resolve("src-tauri/tests/fixtures/notes.rar")) },
      options: JSON.stringify(options),
    } });
    expect(submitted.ok()).toBeTruthy();
    const rarJob = await submitted.json();
    await expect.poll(async () => (await (await request.get(`/api/file-jobs/${rarJob.id}`)).json()).state).toBe("completed");
    const rarResult = await (await request.get(`/api/file-jobs/${rarJob.id}`)).json();
    expect(rarResult.resultFilename).toBe("notes-translated.7z");
    expect(rarResult.translatedSegments).toBe(1);
    const download = await request.get(`/api/file-jobs/${rarJob.id}/download`);
    expect(download.headers()["content-type"]).toBe("application/x-7z-compressed");
    expect((await download.body()).subarray(0, 6)).toEqual(Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]));

    const folder = testInfo.outputPath("sample-folder");
    await mkdir(resolve(folder, "nested"), { recursive: true });
    await writeFile(resolve(folder, "nested/notes.txt"), "Hello folder");
    await writeFile(resolve(folder, "keep.bin"), Buffer.from([0, 255]));
    await page.addInitScript(({ options }) => {
      localStorage.setItem("tranova-language", "en");
      localStorage.setItem("tranova-file-options", JSON.stringify(options));
    }, { options });
    await page.goto("/");
    await page.getByRole("button", { name: "Files", exact: true }).click();
    await page.locator("input[webkitdirectory]").setInputFiles(folder);
    await expect(page.locator(".drop-zone")).toContainText("2 files");
    const queued = page.waitForResponse((response) => response.url().endsWith("/api/translate-file") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Translate file", exact: true }).click();
    const folderJob = await (await queued).json();
    await expect.poll(async () => (await (await request.get(`/api/file-jobs/${folderJob.id}`)).json()).state).toBe("completed");
    const result = await (await request.get(`/api/file-jobs/${folderJob.id}`)).json();
    expect(result.resultFilename).toBe("sample-folder-translated.7z");
    expect(result.translatedSegments).toBe(1);
    const folderDownload = await request.get(`/api/file-jobs/${folderJob.id}/download`);
    expect((await folderDownload.body()).subarray(0, 6)).toEqual(Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]));
  } finally {
    await request.delete(`/api/providers/${providerId}`);
    await new Promise<void>((done, reject) => server.close((error) => error ? reject(error) : done()));
  }
});
