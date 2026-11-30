# PromLex · 语锚

[简体中文](README.zh-CN.md) · [Download PromLex](https://github.com/jks-liu/PromLex/releases/latest) · [Watch the walkthrough](docs/media/promlex-tour.mp4) (Mandarin audio, English and Chinese subtitles)

PromLex translates text, documents and folders with a cloud or local AI model of your choice. Use a glossary to keep technical terms consistent, or export a document with the original and translation together for review.

![An English departure reminder and its Chinese translation, with the Sailing terms glossary selected](docs/media/translate-en.png)

## Install and connect a model

1. Download the package for Windows, macOS or Linux from the release page above. On macOS, choose the build for your processor (Apple Silicon or Intel). Install and launch PromLex.
2. Open **AI providers → Add provider**. Enter a name and an OpenAI-compatible API base URL ending in `/v1`. For example, if Ollama is running locally on its default port, use `http://127.0.0.1:11434/v1`. Enter an API key if your service requires one.
3. Use **Discover models** or enter the model ID from your provider. Set **Text endpoint** to `/responses` or `/chat/completions`, whichever the model supports. Check the context size, leave **Enabled** selected, then **Save**.
4. Click **Test** beside the saved provider. If the test fails, check the URL, endpoint, model ID and key. For a local model, also check that the runtime is running and the model is installed.

<img src="docs/media/provider-en.png" width="440" alt="Ollama provider settings showing the local API URL, model ID and Chat Completions endpoint">

While PromLex is running, you can open the same workspace in a browser on this computer at `http://127.0.0.1:48731`. Both interfaces share providers, glossaries and history. The selected AI provider receives the content you translate.

## Translate a passage

1. Open **Translate** and select the provider and target language. PromLex detects the source language. If the passage is already in the target language, PromLex translates it into the **Secondary language**.
2. Paste the passage into **Source**. For a one-off request, enter **Translation instructions**, such as “Use short sentences suitable for a ship’s checklist.” For recurring work, save the instruction in **Prompts** and select that template next time.
3. To use a preferred term, open **Glossaries → New glossary**, add a source term and its translation (for example, *logbook* → *航海日志*), and save. Back in **Translate**, tick the glossary. You can select several glossaries or mark a product name **Do not translate**.
4. Click **Translate** and review the result alongside the source. **Copy result** copies the raw text even when **Render Markdown** is on. Open **History** to revisit a translation.

## Translate a document or folder

![Harbor guide.md selected on the Files page with Original + translation as the output format](docs/media/files-en.png)

1. Open **Files**. Drop in a document or archive, or use **Choose folder** for a directory. Select the target language, provider and any glossaries.
2. Under **Output format**, choose **Translation only** for a finished document or **Original + translation** to review each passage with its translation. In bilingual mode, you can customize the separator.
3. Click **Translate file** and follow **Translation jobs**. When the job finishes, choose **Download translation**. If the job reports failed batches, use **Retry failed batches** before downloading.

| Input | What to expect |
| --- | --- |
| PDF, DOCX, PPTX, XLSX | Structure and formatting are retained where the format permits. Check the job for PDF pages where the translation could not fit. |
| TXT, Markdown, HTML, CSV, JSON, SRT, VTT | Translate prose, structured content or subtitles in their original file format. |
| PNG, JPG, WebP and embedded Office images | Enable image input/output for a provider that supports image input and the Responses API’s `image_generation` tool. |
| Folders, ZIP, RAR, 7z, tar and compressed tar | Download a 7z archive with relative paths preserved. Unsupported files and nested archives pass through unchanged. Inputs may contain up to 10,000 entries and 75 MB expanded. Use single-part, unencrypted archives. |

For a folder or archive, **Choose output folder** saves each completed file as it finishes. Start with an empty output folder for a new project. To resume, submit the same source and select the same output folder. PromLex reuses files with matching relative paths. Browser folder writing requires a compatible browser such as Chrome or Edge on localhost or HTTPS.

Build instructions, tests, packaging and release procedures are in the [development guide](DEVELOPMENT.md).

Copyright LIU Jinchen
