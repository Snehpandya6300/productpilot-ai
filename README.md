# ProductPilot AI

A local-first AI jewellery photography studio for Windows. Upload one real product photograph, choose a photography preset, and generate studio, luxury, lifestyle and advertising images with any OpenAI-compatible image model (OpenAI's `gpt-image` models by default). Everything — originals, results and project history — stays on your PC.

Two providers are configured separately: an **image provider** (must serve `/v1/images/generations` and `/v1/images/edits`) and a **text AI provider** for prompt work. Either can point at any OpenAI-compatible host.

```
http://localhost:3000
```

This is a personal desktop application. There are no accounts, subscriptions, payments, teams or cloud storage.

---

## Live demo

A static demo of the studio UI runs on Vercel: <https://productpilot-ai-sneh11.vercel.app>

The demo has no server. Its `/api` calls are answered from committed JSON in `demo/mock/`, so it only shows the interface; upload and generation run in the local app. Rebuild it with `node scripts/build-demo.js`. The Vercel project uses `demo` as its root directory.

---

## Host on a free always-on server

Oracle Cloud's "Always Free" plan gives a small virtual machine with no time
limit. SQLite and the images stay on that machine's own disk, so the studio runs
exactly as it does on your PC, and the link stays the same while your PC is off.

1. Make an Oracle Cloud account. Oracle asks for a card to prove who you are. The
   Always Free parts are not charged.
2. Create a compute instance:
   - Image: Ubuntu 24.04.
   - Shape: `VM.Standard.A1.Flex` (Arm), 1 OCPU and 6 GB is enough. The AMD
     micro shape (1 GB memory) also works, but it is slow.
   - Add a public IPv4 address and keep the SSH key it gives you.
3. Open the web ports: Networking → your VCN → Subnets → the public subnet →
   Security Lists → Default → **Add Ingress Rule**. Add TCP 80 and TCP 443 from
   `0.0.0.0/0`.
4. Connect and run the setup:

   ```bash
   ssh -i key.pem ubuntu@<your-ip>
   sudo apt-get update && sudo apt-get install -y git
   git clone https://github.com/Snehpandya6300/productpilot-ai.git
   sudo bash productpilot-ai/deploy/setup.sh
   ```

   The script installs Node 24 and Caddy, starts the studio as a service, and
   prints the link and the admin password.
5. Open the link. Go to **Settings**, type the admin password, then paste your
   key: switch to Cloudflare and paste the account ID and token you already use,
   or keep OpenAI and paste that key. The key is saved in `secrets.json` on the
   server. Visitors never see it.
6. Update later with `sudo bash /opt/productpilot/deploy/setup.sh` (the data
   stays). Watch the log with `journalctl -u productpilot -f`.

Things to know:

- Oracle may stop an Always Free machine that stays mostly idle for 7 days. Use
  the studio now and then, or move to a paid server later.
- One password protects the settings, not the library. Everyone can see and
  delete projects. Send the link only to people you trust.
- Every image is billed to your key.

## Host it for other people (shared studio, paid plan)

To let other people really generate images, run the full app on a host that gives
a real disk, and keep the API key on the server. Vercel cannot do this: it has no
permanent disk, and it stops a request that runs too long.

1. Create a Render account and connect this GitHub repository.
   `render.yaml` already describes the service: Node, plan `starter` (a disk
   needs a paid plan, about 7 USD a month), a 1 GB disk at `/var/data`, and
   `DATA_DIR` + `STORAGE_ROOT` pointing at it.
   In Render choose **New → Blueprint**, pick this repository, and apply.
2. Fill the secret values in the Render dashboard under **Environment**:
   - `ADMIN_PASSWORD` — your admin password. Only this password can change the
     provider, the keys, the storage folder or the defaults.
   - `IMAGE_API_KEY` — your image provider key. Other people never see it; the
     browser only talks to your server.
   - Optional: `IMAGE_BASE_URL`, `OPENAI_IMAGE_MODEL`, `ASSISTANT_API_KEY`,
     `ASSISTANT_BASE_URL`, `ASSISTANT_MODEL`.
3. Open the Render URL. The studio works for every visitor. Open **Settings**,
   type the admin password once, then set the model and the key and press
   **Test connection**.

Notes:

- Without `ADMIN_PASSWORD` the settings stay open, and any visitor could replace your key. Always set it on a shared studio.
- Settings saved in the browser screen are written to `data/secrets.json` on the disk, so a restart keeps them.
- Everyone shares one library, so anyone can delete a project. Send the link only to people you trust.
- Every image is billed to your key.
- Free alternative: keep the app on your PC and put a free Cloudflare Tunnel in front of it. The public link works only while your PC is on. Set `ADMIN_PASSWORD` there too.

---

## What it does

| Area | Details |
| --- | --- |
| **AI Studio** | Upload one photograph, pick one of 10 photography presets, tune product / scene / output controls, generate 1–4 variations |
| **Mode A — AI studio edit** | Sends your original photograph to the image-edit API with a structured prompt. Fastest, but AI can subtly reinterpret fine details |
| **Mode B — Product preservation** | Runs background removal locally in the browser, generates an **empty background plate**, then composites your untouched cutout onto it with Sharp. Your product pixels are preserved |
| **Library** | Before/after comparison, large preview, downloads, ZIP export, delete |
| **Projects** | Rename, duplicate, delete, reopen, full generation history |
| **Settings** | Image provider (OpenAI-compatible or Cloudflare free tier), key/model, optional AI prompt assistant, defaults, output format, storage folder, connection test, cache cleanup |
| **AI prompt assistant (optional)** | A second, OpenAI-compatible text model that rewrites your creative direction. It is only used by the *Improve with AI* button — the image model still makes the photograph |

---

## Requirements

- Windows 10 or 11 (64-bit)
- **Node.js 22.5 or newer** — tested on Node 24.14. Node 22.5+ is required because the app uses the built-in `node:sqlite` module (no native database build needed).
- An API key for an **image-capable** OpenAI-compatible provider (OpenAI, or another host that serves the images endpoints). Text-only hosts such as `100milionseek.top` cannot generate images
- Internet access for generation. The **first** background-removal run also downloads the local segmentation model (~40 MB) once; after that it runs offline.

---

## 1. Install Node.js

1. Go to <https://nodejs.org> and download the **LTS** installer (`.msi`).
2. Run it and keep the default options (this adds `node` and `npm` to your PATH).
3. Open a new Command Prompt and check:

   ```bat
   node -v
   npm -v
   ```

You should see something like `v24.x.x`. If you see "not recognized", re-run the installer and choose "Add to PATH", then reopen the terminal.

---

## 2. Install the application

Open Command Prompt in this folder (the one containing `package.json`) and run:

```bat
npm install
```

This installs Express, OpenAI SDK, Multer, Sharp, SQLite access, and copies Bootstrap, GSAP and Lucide into `public/vendor` (they are already committed, so the UI works offline).

> If `npm install` fails while building Sharp, confirm you are on a 64-bit Node install and run `npm install` again. Sharp ships prebuilt Windows binaries, so no Visual Studio build tools are needed.

---

## 3. Get an image provider API key

Using a different provider instead of OpenAI? Skip this section and use that provider's base URL and key — everything below is identical.

1. Sign in at <https://platform.openai.com>.
2. Open **API keys** → <https://platform.openai.com/api-keys> → **Create new secret key**.
3. Copy the key (`sk-…`). You will not be able to see it again.
4. Make sure the account has billing credit: <https://platform.openai.com/settings/organization/billing>.

Image generation is billed per image by OpenAI. Check the current image model pricing before generating large batches.

---

## 4. Set the API key

**Recommended (inside the app):** start the app, open **Settings → Image provider**, set the **Base URL** (for example `https://api.openai.com/v1`), paste the key, press **Save key**, press **Save provider**, then **Test connection**. The key is written to the backend `.env` file only; the browser never receives it.

**Or edit `.env` directly** (copy `.env.example` if `.env` is missing):

```ini
IMAGE_BASE_URL=https://api.openai.com/v1
IMAGE_API_KEY=your-image-provider-key
OPENAI_IMAGE_MODEL=gpt-image-2.6-sunburst
PORT=3000
MAX_UPLOAD_MB=20
```

`OPENAI_API_KEY` is still read as a fallback when `IMAGE_API_KEY` is empty, so older setups keep working.

`.env` is the single source of truth for local configuration and is listed in `.gitignore`. Never put the key in frontend files, screenshots or chat.

---

## 5. Start the app

Double-click:

```
START-PRODUCTPILOT.bat
```

The script checks Node, installs dependencies on first run, starts the server, and opens your browser at <http://localhost:3000>. Keep the console window open while you work; close it or press `Ctrl+C` to stop.

Manual start:

```bat
npm start
```

The server binds to `127.0.0.1` only, so it is not reachable from other machines.

---

## 6. Use it

1. **New project** → drop a jewellery photograph (JPG, PNG or WEBP, up to 20 MB).
2. Pick a **photography style** on the right (White Studio, Luxury Beige, Black Velvet, Marble, Floral, Wedding, Macro, Model, Minimal Luxury, Festive).
3. Adjust product category, material, background, lighting, composition, aspect ratio, format, quality and variations. Every control is sent to the prompt or the API request — nothing is decorative.
4. Choose a mode:

   - **AI studio edit** → press *Generate photograph*.
   - **Product preservation** → press *Remove background* (runs on this PC), inspect and tick **approve**, press *Generate background*, then *Compose image*. You can scale, offset and add a shadow.

5. Results appear under the stage. Click any image for the full preview and the draggable before/after comparison.
6. Download a single image, or **Download all** for a ZIP of the project (generated images + original + `metadata.json`).

Real progress is streamed from the server (`Upload complete → Preparing image → Sending to AI → Generating photography → Processing output → Saving image`). No fake percentages are shown.

---

## Where files are stored

Default root: `storage/` inside this folder.

| Folder | Contents |
| --- | --- |
| `storage/originals/` | Your uploaded photographs, byte-for-byte unchanged, one file per project |
| `storage/generated/` | Every generated photograph and background plate |
| `storage/backgrounds/` | Reserved for background plates (plates currently save into `generated/` and are labelled by role) |
| `storage/cutouts/` | Transparent PNG cutouts used by preservation mode |
| `storage/tmp/` | Short-lived upload and processing files (cleared with "Clear temporary cache") |
| `data/productpilot.sqlite3` | SQLite database: projects, generations, history |
| `data/settings.json` | Studio defaults and the storage root |

You can change the image root in **Settings → Local storage**. Existing images keep working from their original absolute paths.

Originals are never modified automatically. Deleting a generated image never deletes the original. Deleting a project asks for confirmation and removes its records; files are only removed from disk when the cleanup option is used by the app's own delete flow.

---

## Changing the image provider or model

- In the app: **Settings → Image provider** (base URL + model), **Image model**.
- Or in `.env`: `IMAGE_BASE_URL=...` and `OPENAI_IMAGE_MODEL=...`.

Defaults and supported parameters are validated against the current OpenAI Images API:

| Setting | Values used by the app |
| --- | --- |
| Edit endpoint | `POST /v1/images/edits` (reference-image editing) |
| Generation endpoint | `POST /v1/images/generations` (background plates) |
| Sizes | `1024x1024`, `1024x1536`, `1536x1024`, plus exact sizes such as `1024x1280` / `1152x1536` / `864x1536` / `1536x864` on models that accept arbitrary multiples of 16 |
| Quality | `low`, `medium`, `high`, `xhigh`, `max`, `auto` |
| Output | Requested PNG from the API, converted locally to PNG / JPEG / WEBP |

`gpt-image-1` was shut down by OpenAI on 23 October 2026, so it is not offered. The app never hard-codes a model: it reads `OPENAI_IMAGE_MODEL` and falls back to `gpt-image-2.6-sunburst`. If your account cannot use the configured model, generation fails with a clear message and you can change the model in Settings without touching code.

Aspect ratios using non-native dimensions are generated at the closest supported size and **cropped/resized locally with Sharp** to 1800 px (1:1), 1440×1800 (4:5), 1440×1920 (3:4), 1080×1920 (9:16) or 1920×1080 (16:9).

If a model does not return several images per request, the app issues separate requests (two at a time) and reports per-variation progress.

---

## Free image generation: Cloudflare Workers AI

If you do not have (and do not want) an OpenAI key, the image provider can be switched to **Cloudflare Workers AI**, which keeps a free daily allowance with no card: **10,000 neurons/day**, roughly **170 FLUX.1 [schnell] images** at 1024×1024 with 4 steps. The allowance resets at 00:00 UTC.

Setup:

1. Create a free account at <https://dash.cloudflare.com/sign-up/workers-and-pages>.
2. In the dashboard open **Workers AI → Use REST API**.
3. Press **Create a Workers AI API Token**, copy the token, and copy your **Account ID** from the same panel.
4. In the app: **Settings → Image provider → Provider → Cloudflare Workers AI**, paste the account ID, press **Save token**, press **Save provider**, then **Test connection**.

What it can and cannot do:

- **Product preservation** works fully: the app generates the empty background plate with FLUX and Sharp composites your untouched cutout on top. The free quota is plenty for this.
- **AI studio edit** does *not* work: Workers AI has no image-edit endpoint, so the studio mode explains this and points you at preservation mode instead of failing with a cryptic error.
- FLUX is text-to-image, so a background it invents will not match a specific product's original scene — that is exactly why preservation mode is the recommended path here.
- The token is stored only in `.env` as `CLOUDFLARE_API_TOKEN`; the account ID and model live in `data/settings.json`.

Equivalent `.env` values:

```ini
IMAGE_PROVIDER=cloudflare
CLOUDFLARE_ACCOUNT_ID=your-account-id
CLOUDFLARE_API_TOKEN=your-token
CLOUDFLARE_IMAGE_MODEL=@cf/black-forest-labs/flux-1-schnell
```

---

## Optional AI prompt assistant

Besides the OpenAI image model, the studio can use a second OpenAI-compatible **chat** endpoint to turn a one-line instruction into a proper art-direction brief. It never generates or edits pixels; the text it returns is placed in *Creative direction*, where you can edit or delete it before generating.

**In the app:** **Settings → AI prompt assistant** → enter the base URL, model ID and the provider's API key → **Save model** → **Test connection**. The test sends one tiny chat request, so it proves the endpoint actually answers chat completions rather than just a model list.

**In `.env`:**

```ini
ASSISTANT_API_KEY=your-provider-key
ASSISTANT_BASE_URL=https://100milionseek.top/v1
ASSISTANT_MODEL=deepseek-v4.1-flash-free
```

Notes:

- The base URL must include the version path (`/v1`) and the provider must accept the OpenAI chat-completions shape.
- The key is stored only in `.env` as `ASSISTANT_API_KEY` and is shown masked afterwards. Custom providers use their own key formats, so no `sk-` prefix is required.
- Leave `ASSISTANT_API_KEY` empty to disable the assistant. The image studio works exactly as before; *Improve with AI* just reports that no key is saved.
- This endpoint receives only your written direction and the selected preset names — never your photograph.

---

## Privacy and security

- Server binds to `127.0.0.1`; cross-origin writes are rejected.
- Uploads are validated by magic-byte signature, MIME type, size and minimum dimensions.
- Files are only ever served by database lookup; user-supplied paths are never used (no path traversal).
- API keys live in `.env`, are written only by the backend, and are shown masked (`abc••••••••1234`) afterwards.
- Generated filenames are randomised; output is written atomically after the API succeeds.
- Original photographs are never deleted automatically.
- **Images leave this computer only when you press Generate** — they are sent to the image provider you configured, for editing/generation. Background removal runs locally in your browser (WebAssembly) and the cutout is sent only to your own local server.
- No analytics, telemetry or external storage.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `Port 3000 is already in use` | Close the other ProductPilot window, or set another port in `.env` (`PORT=3001`) and open `http://localhost:3001` |
| `node` / `npm` not recognised | Install Node.js LTS and reopen the terminal |
| `Cannot find module` after an update | Run `npm install` again in this folder |
| `401 Unauthorized` | Key is wrong/revoked, or belongs to a different host than the saved base URL — fix both in Settings → Image provider |
| `429` or "no remaining quota" | Add billing credit, or wait if it is a rate limit; your photo and settings are kept |
| "model is not available" | Pick a different model in Settings; not every account has every model |
| Generation times out | The API is slow or the connection dropped. Retry — nothing was overwritten |
| Upload rejected | Use JPG/PNG/WEBP under the limit, at least 200×200 px (1000 px+ recommended) |
| Background removal fails | Reload the page, check your internet for the one-time model download, and confirm the browser is not blocking WebAssembly. Very intricate chains may still need manual clean-up |
| Windows Firewall prompt | Not expected: the server listens on loopback only. If a prompt appears, block public access |
| Blank thumbnails | Reload the page; only the first image is cached by the browser |
| Database looks empty after moving folders | `data/` must stay with the project folder. Image folders can move via Settings |

Need a health check? With the app running:

```bat
npm run check
```

This runs 22–23 real API checks (upload, validation, traversal protection, cutout storage, compositing, ZIP, rename/duplicate/delete, history, settings) and cleans up after itself.

---

## Project structure

```
ProductPilot-AI/
├─ public/
│  ├─ index.html
│  ├─ css/style.css
│  ├─ js/{app,upload,generator,gallery,settings}.js
│  ├─ assets/styles/…            (preset thumbnails)
│  └─ vendor/                    (bootstrap, gsap, lucide, imgly bundle)
├─ src/
│  ├─ server.js
│  ├─ config.js
│  ├─ routes/{upload,generate,projects,images,settings}.js
│  ├─ services/{imageGenerator,promptAssistant,promptBuilder,imageProcessor,backgroundRemoval,styles,jobs,util}.js
│  ├─ database/{db.js,schema.sql}
│  └─ middleware/uploadValidation.js
├─ scripts/{selfcheck.js,imgly-browser-entry.js}
├─ storage/…                     (originals, generated, cutouts, tmp)
├─ data/                         (SQLite + settings)
├─ .env / .env.example
├─ START-PRODUCTPILOT.bat
└─ README.md
```

### API

| Method | Endpoint |
| --- | --- |
| POST | `/api/upload` |
| POST | `/api/generate` → `202 {jobId}` |
| POST | `/api/generate-background` → `202 {jobId}` |
| POST | `/api/cutout` (stores the browser cutout) |
| POST | `/api/compose` |
| GET/POST | `/api/projects` |
| GET/PATCH/DELETE | `/api/projects/:id` |
| POST | `/api/projects/:id/duplicate` |
| GET | `/api/projects/:id/download.zip` |
| GET | `/api/projects/:id/original`, `/api/projects/:id/cutout` |
| GET | `/api/generated` |
| GET/DELETE | `/api/images/:id` |
| GET | `/api/history` |
| GET/POST | `/api/settings` |
| POST | `/api/settings/test-api` |
| POST | `/api/settings/api-key` |
| POST | `/api/settings/assistant-key` |
| POST | `/api/settings/test-assistant` |
| POST | `/api/assistant/enhance` |
| POST | `/api/settings/clear-cache` |
| GET | `/api/jobs/:id`, `/api/jobs/:id/events` (SSE progress) |
| GET | `/api/health`, `/api/styles` |

---

## Honest limitations

- AI editing is generative: even in studio mode it may alter prongs, stone counts, engraving or chain links. Preservation mode exists precisely because of this.
- Local segmentation is a general-purpose model. Fine chains, transparent stones and prong gaps can lose pixels or keep background shadow — always inspect the cutout before compositing (the app requires approval).
- Model imaging style ("Model Photography") is a creative mockup; it is not a true on-body visualisation of your exact piece.
- Multiple variations are separate billed API requests.
- The app is desktop-first; tablet and narrow windows are supported, but it is not a mobile app.

---

## Rebuilding the browser segmentation bundle

Only needed if you change the background-removal library:

```bat
npm run build:remover
```
