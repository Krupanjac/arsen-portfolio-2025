# Architecture

How krupanjac.dev is put together (October 2026, including PR #8's WebGL2 renderer). Known problems are in [ROADMAP.md](ROADMAP.md); this file describes what *is*.

- [System overview](#system-overview)
- [Repository layout](#repository-layout)
- [Frontend](#frontend)
- [Backend: Pages Functions](#backend-pages-functions)
- [Data model](#data-model)
- [Build, prerender and hosting](#build-prerender-and-hosting)
- [Quality gates](#quality-gates)
- [History](#history)

## System overview

```mermaid
flowchart LR
  V([Visitor's browser])
  subgraph CF [Cloudflare Pages: project krupanjac]
    S[Static assets: prerendered HTML, JS, CSS, i18n JSON, resume PDF]
    F[Pages Functions: functions/api]
  end
  D1[(D1 portfolio: posts table)]
  KV[(KV USERS: bcrypt hashes)]
  IK[ImageKit: image CDN and uploads]
  TS[Cloudflare Turnstile]
  V -- pages and assets --> S
  V -- /api requests --> F
  F --> D1
  F --> KV
  F -- siteverify --> TS
  V -- images with URL transforms --> IK
  V -- signed uploads, admin only --> IK
```

- **The site is static.** `ng build` prerenders the Angular app into HTML at build time, and Cloudflare Pages serves `dist/arsen-portfolio-2025/browser`. No Node server runs in production. `src/server.ts` (Express) only backs `npm run serve:ssr:*` locally and the CLI's dev server.
- **The API is Cloudflare Pages Functions.** Each file in `functions/api/` becomes a route under `/api/`. Bindings come from `wrangler.toml`: `PORTFOLIO` (D1) and `USERS` (KV).
- **Content is a tiny CMS.** The Projects and Experience sections render rows from one D1 table. The owner edits them in a Dashboard modal after logging in.
- **External services:** ImageKit for image storage and resizing, Turnstile as a bot check on login.

## Repository layout

| Path | What lives there |
|---|---|
| `src/main.ts`, `src/app/app.config.ts` | Browser bootstrap: hydration, router, animations, `HttpClient` (fetch backend), ngx-translate with an HTTP loader for `/i18n/*.json` |
| `src/main.server.ts`, `src/app/app.config.server.ts`, `src/app/app.routes.server.ts`, `src/server.ts` | Server bootstrap, used only for prerendering and local SSR. Every route is `RenderMode.Prerender` |
| `src/app/app.component.*` | The page itself: an ordered list of `<section id>` blocks, plus overlays |
| `src/app/layout/` | Page chrome shared across sections (nav, hero, hero render stage, play button, footer) |
| `src/app/gfx/` | The WebGL2 renderer: engine classes, two Angular wrappers, shaders and the palette (see [Renderer](#renderer)) |
| `src/app/{home,experience,projects,about,contact}/` | One folder per page section |
| `src/app/{admin-editor,login,blog-modal,resume-modal}/` | Dialog content: CMS editor, login form, project viewer, resume viewer |
| `src/app/{admin,blog-list}/`, `auth.guard.ts`, `auth.service.ts` | Routed pages that never render, because there is no router outlet (see below) |
| `src/app/shared/` | Directives, pipes and small components: `appTerminalTyping`, `appTooltip`, `markdown`, `markdownInline`, `month`, `<app-markdown-body>`, `<app-relief>` |
| `src/styles.scss` | Tailwind import, theme tokens, helper classes, global rules |
| `src/testing/` | `provideTestDeps()` for component specs |
| `public/` | Copied as-is to the site root: `i18n/`, `_redirects`, `robots.txt`, `sitemap.xml`, `favicon.ico`, `Arsen_Djurdjev_Resume.pdf` |
| `functions/api/` | Pages Functions (Workers runtime) |
| `migrations/` | D1 migrations (`0001_create_posts.sql`) |
| `scripts/` | `check-i18n.mjs` (catalog checker), `gen.js` (bcrypt hash for an admin user) |
| `.claude/`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md` | Agent harness: instructions, settings, hooks, playbooks |

## Frontend

Angular 19 with standalone components, zone.js change detection, `*ngIf`/`*ngFor` templates, Tailwind CSS v4 and ngx-translate v17.

### Page composition

The router has no outlet: `AppComponent` renders every section directly, in this order.

| # | Anchor | Component | Content comes from |
|---|---|---|---|
| 1 | `#start` | `HeroComponent`, which mounts `HeroRenderComponent`: a fixed full-viewport WebGL2 stage behind the whole page | i18n `HERO.*`, social links in the template |
| 2 | `#home` | `HomeComponent` + `TechStackComponent` | i18n `HOME.*`; the groups and their logos are listed in `tech-stack.component.ts` |
| 3 | `#resume` | `PlayButtonComponent`, the **Fullscreen renderer** control. Despite the anchor name, the resume button is in the hero | — |
| 4 | `#experience` | `WorkComponent` (selector `app-experience`, a legacy class name) | D1 posts with `category = 'experience'`, newest first, by year |
| 5 | `#projects` | `ProjectsComponent`, which opens `BlogModalComponent` | D1 posts with `category = 'project'`: the pinned ones first, the rest grouped by year |
| 6 | `#about` | `AboutComponent`: who he is, and a table of what he works on | i18n `ABOUT.*` |
| 7 | `#contact` | `ContactComponent`: a button and a table of addresses | i18n `CONTACT.*`; the address `contact@krupanjac.dev` is in the component |
| — | footer | `FooterComponent` | i18n `FOOTER.*` |

Overlays:

- **Resume modal:** the PDF in an `<iframe>`, plus a download link. Its code loads the first time it opens (`@defer`).
- **Dashboard modal:** lives inside `NavComponent`; shows login or the Dashboard, both in `@defer` blocks so visitors never download them.
- **Fullscreen renderer:** a close button shown only in that mode.

**Fullscreen renderer.** `PlayStateService.isPlaying` hides the nav, every section and the footer, leaving the renderer and its HUD. Controls, handled in `hero-render.component.ts`:

| Input | Effect |
|---|---|
| Pointer | Look around |
| `1` / `2` / `3` | Pin the internal resolution at 50 / 75 / 100 % |
| `A` (or `0`) | Hand resolution back to the dynamic scaler |
| Click the HUD readout | Expand GPU time, p95 and fill rate |
| `Esc` | Leave fullscreen |

A help overlay lists these for 3 s after the control is pressed.

### Components worth knowing

| Component | Notes |
|---|---|
| `NavComponent` (`layout/nav`) | Three pieces with the same sections. **The bar** stands along the top of the hero. **The column** stands in the margin beside the rail (`--rail`) for the rest of the page: the sections, the headings of the open one under it (`.rail-mark[id]`, the years), and the tools at the bottom. **The dock** is a phone's version of the column, along the bottom edge; there the bar leaves with the hero. The bar folds into the column over the first 90 to 260 px of scrolling, done before the hero's copy reaches the top: `pose()` (`fold.ts`) gives a word's place at each point, and `fold()` plays it as Web Animations on a `ScrollTimeline`, or from `requestAnimationFrame` where there is none. At the swap the bar's words and the column's lie exactly on each other. With motion off (the system's setting, or the choice on the HUD) one fades into the other. One scroll listener outside the zone marks the section and the year that a reading line crosses (`reading-line.ts`: independent of section height, and the line glides to the bottom edge over the last half screen) and re-enters the zone only when one of them changes. Smooth scrolling is its own rAF ease that stops on wheel/touch/key input. Language toggle (en/sr) has a 1 s cooldown and is saved in `localStorage.lang`. Theme toggle sets `data-theme` on `<html>` (dark by default) and saves it in `localStorage.theme`. Hosts the Dashboard modal and checks the session with a direct `fetch('/api/session')`. |
| `HeroComponent` | Name scramble: every 2.6 s one glyph of "Đurđev" flips briefly. Also the discipline line, social links, the resume button (emits `openResumeModal`) and a scroll hint. Mounts the render stage |
| `HeroRenderComponent` (`layout/hero-render`) | The stage: a still, then the terrain surface, contour-field surface and frame HUD (see [Startup](#renderer)). Smooths pointer and scroll input, re-reads the palette when `data-theme` changes, parks the terrain past 1.35 viewport heights, fades into the page through the `--stage-veil` CSS variable, and owns the fullscreen keys and the play/pause state (`MotionPreference`) |
| `GpuSurfaceComponent` (`gfx/gpu-surface`) | Wraps one `ShaderSurface` on a canvas, outside Angular's zone. Inputs `active` (start parked or running), `still` (hold the picture; `null` follows `prefers-reduced-motion`), `qualityLock`, `frameCap` and `powerPreference` (default `'default'`). Emits `ready` (capabilities), `firstFrame`, `stats` (about 6 times a second, and after each still frame) and `failed` |
| `FrameHudComponent` (`gfx/frame-hud`) | Live frame time, FPS and a frame-history graph from the terrain surface; click to expand. Carries the renderer's play/pause button, and reads "paused" (plus "reduced motion" when that's why) instead of a stale frame rate. Goes `inert` and stops drawing while faded out. It's a fixed layer of its own (z-index 20) above the hero copy (z-10): inside the stage it sat under the copy and never got a click |
| `TechStackComponent` | One row per group, each item with its logo from `public/stack` (Devicon, MIT; Linux and Ollama from Simple Icons, CC0) or a line icon where there is no logo. Names come from `HOME.STACK.GROUPS.*` and `HOME.STACK.ITEMS.*` |
| `ProjectsComponent` | The archive: `projectYears()` (`projects/project-cards.ts`) groups posts by year, three to a row; each year is a heading, which the nav lists. A row's plates split its width by the shape of their covers, which are read from 64 px versions before the placeholders are swapped out, so nothing reflows. A cover without an ImageKit variant, such as `/posts/x.webp`, is taken as 16:9 until it loads: any other shape moves the rows a little. `firstSentence()` takes the caption from the description without the markdown renderer. A project without images, or whose cover fails, gets an `<app-relief>`. Placeholder, empty and failed states are separate; the server renders the placeholders. Opening and closing run as a view transition in which the plate and the viewer's image are one element (`project-plate`); without support or with reduced motion the viewer just appears |
| `BlogModalComponent` | Project viewer, a native modal `<dialog>` that exists only while it is open. Images on a stage that keeps its size (arrow keys, swipe, thumbnails, ImageKit `srcset`). A step keeps the old image until the next one is decoded at full size, then an edge wipes across in the direction of travel while the frame takes the new shape; with reduced motion the two dissolve, unless the visitor turned motion on at the renderer. Both neighbours are fetched ahead, and a thin line shows when one still takes longer than 250 ms. The write-up beside it as `<app-markdown-body>`; the window is as tall as the longer of the two. Tab wraps inside, and focus goes back to the card. It locks the page with `overflow: hidden` on `<html>`, not `position: fixed`, because the scroll position drives the renderer and the nav |
| `ReliefComponent` (`shared/relief`) | A survey sheet generated from a seed text: value noise, marching squares and `--relief-*` tints as inline SVG. Same text, same ground. Plain arithmetic, so it also renders on the server |
| `DashboardComponent` (`dashboard/`) | The owner's panel in the nav's modal: Overview (visits, sources, countries, what was opened, from `/api/stats`) and Posts. English only, and not in the i18n catalogs, which every visitor downloads |
| `AdminEditorComponent` | The Dashboard's Posts tab: list with search and filter, and CRUD for posts. Tags are entered as comma-separated text; category is a select; `created_at` is a `datetime-local` stored as epoch seconds; multiple images upload to ImageKit; markdown preview. Experience posts drop their images on save |
| `LoginComponent` | Injects the Turnstile script on demand (the site key is hardcoded) and keeps submit disabled until a token arrives. On success it fires a `window` `auth:login` event, which the nav listens for, and navigates to `/admin`, which ends up back at `/` (see below) |

### Routing (vestigial)

`app.routes.ts` declares `''`, `projects`, `experience`, `about`, `blog`, `contact`, `admin` (behind `authGuard`), `resume`, `cv` and `**`, but no template contains `<router-outlet>`. As a result:

- every route renders the same single page: the seven page routes are prerendered as byte-identical HTML files (`/cv` and `/resume` are redirects and produce none);
- `AdminComponent`, `BlogListComponent`, `authGuard` and `AuthService` never take effect, and the CMS really lives in the nav's Dashboard modal;
- `/resume` and `/cv` are served by `public/_redirects` as 301s to the PDF before Angular is involved.

### Shared building blocks

| Piece | Behaviour |
|---|---|
| `appTerminalTyping` | When the language changes, erases and retypes the element's text with a cursor. If the element has `data-i18n-key`, it reads the new translation from `TranslateService` directly, so it doesn't race the pipe. `triggerTyping(text)` is a one-shot reveal (nothing uses it now). It works through `innerHTML`, in the browser only: on the server its per-character timers held every render open (PERF-5) |
| `appTooltip` | Appends a fixed-position bubble to `<body>` on hover or focus and toggles it on touch. Translates its text if it looks like a key. Injects its CSS once. Sets `tabindex="0"` on its host. Follows window scroll/resize outside Angular's zone, and only while a bubble is showing |
| `markdown` / `markdownInline` pipes | `marked` (GFM, `breaks: true`), then DOMPurify in the browser. Headings start at `<h3>` and keep the author's level as a class (`md-h1`…), `---` is always a divider, pasted directory trees become code blocks, a line that is only links becomes a row of buttons (`md-links`), and links off the site open in a new tab. `<app-markdown-body>` adds the typography. On the server only a regex strip runs, which is weaker, so it doesn't matter today only because posts never render on the server |
| `safeUrl` pipe | `bypassSecurityTrustResourceUrl`. Only used for the static resume path |

### Services

| Service | Role |
|---|---|
| `BlogService` | `GET/POST/PUT/DELETE /api/posts`. Projects and Experience each call `list()`, so one page load makes two identical requests |
| `ImagekitService` | Builds transformation URLs (preview, responsive `srcset`, modal sizes) and uploads with signed parameters from `/api/imagekit-auth`. The public key and URL endpoint are hardcoded |
| `VisitsService` | Counts the page view, the sections reached, projects opened and links clicked, once each per page load, and sends them to `/api/visit` with `sendBeacon`. Stores nothing on the device |
| `PlayStateService` | `BehaviorSubject<boolean>` for play mode |
| `LoginService` | `POST /api/login` with the Turnstile token |
| `AuthService` | Session check through `HttpClient`. Only used by the unreachable guard |

### Styling and theming

- **Tailwind v4** comes in through PostCSS (`.postcssrc.json`) and `@use "tailwindcss"` in `src/styles.scss`. There's no `tailwind.config`, and no `@theme` block.
- **Theme tokens** are CSS custom properties: light values on `:root`, dark values on `:root[data-theme='dark']`. They are `--color-bg`, `--color-surface`, `--color-text`, `--color-accent`, `--color-accent-rgb` and friends.
- **Hand-written helpers** turn tokens into classes, all with `!important`: `.text-accent`, `.text-primary`, `.text-secondary`, `.text-muted`, `.text-faint`, `.bg-surface`, `.bg-surface-alt`, `.border-base`, `.border-divider`. Because Tailwind never sees the tokens, utilities such as `bg-accent/80`, `ring-accent` or `from-surface/70` silently produce nothing (ROADMAP BUG-1).
- **Type:** Space Grotesk (display), IBM Plex Sans (body) and JetBrains Mono (measurements, paths) from Google Fonts, exposed as `--font-display`, `--font-body` and `--font-mono`.
- **Scale (everything below the hero).** Also tokens in `src/styles.scss`; use them instead of new numbers:
  - Type: `--text-label` (12 px, the floor: nothing is smaller), `--text-small` (14), `--text-body` (16), `--text-lede` (16–18), `--text-item` (17–19, the name of a thing in a list), `--text-head` (20–25, a dialog's title or a year), `--text-title` (28–40, every section title).
  - Space: `--space-section` (48–72), `--space-block` (28–40, between the blocks of a section), `--space-item` (16–20).
  - Widths and parts: `--page` (1180 px, the hero's column, which everything below keeps), `--rail`, `--gutter`, `--measure`, `--content-max`, `--nav-bar` (the dock), `--control` (44 px), `--radius-plate`, `--radius-control`, `--radius-sheet`.
  - Classes: `.section-grid` (the content beside the nav's margin), `.section-body` or `.section-head`, `.section-title`, `.section-lede`, and `.rail-mark` for the heading of a stretch, such as a year; with an `id`, the nav lists it. A `<dl class="facts">` is a table of names and texts (tech stack, About, Contact).
- **Renderer palette:** the `--gfx-*` tokens, also in `src/styles.scss` (see [Renderer](#renderer)).
- **Theme rules inside component stylesheets** must use `:host-context(html[data-theme='dark'])` / `:host-context(html:not([data-theme='dark']))`. A `:root[...] .x` selector never matches there, because emulated encapsulation tags the `:root` compound with the component attribute; that's how the hero's light-theme scrim was silently dead.
- **Global rules:** `user-select: none` on `html, body`, `a { cursor: default }`, and hidden scrollbars.
- **Section layout:** a two-column grid. The margin left of the page (`--rail`, at least 9.5rem) belongs to the nav, which also draws the line beside it; the content ends where the hero's column does. Below `md` there is one column.

### Internationalisation

- ngx-translate v17 with `TranslateHttpLoader` (`/i18n/{lang}.json`). Default `en`; the choice is saved in `localStorage.lang`. `<html lang>` follows it (`en`, `sr-Latn`). The prerendered page carries the English catalog in Angular's transfer state, so English boots without a request; for Serbian the head script preloads `sr.json`.
- `public/i18n/en.json` and `sr.json` hold 140 keys each, grouped `NAV`, `HERO`, `HOME`, `ABOUT`, `CONTACT`, `PROJECTS`, `EXPERIENCE`, `PLAY`, `HELP`, `HUD`, `LOGIN`, `RESUME`, `TOOLTIP`, `FOOTER`. Serbian is Latin script.
- `npm run check:i18n` enforces parity, non-empty values, matching `{{params}}`, and that every key used in `src/` exists. It warns about unused keys (6 today). Keys built at runtime (`HOME.STACK.ITEMS.` + key and the like) are allowed for in `DYNAMIC_PREFIXES`.

### Renderer

`src/app/gfx/` is a small WebGL2 engine with no dependencies. The core classes know nothing about Angular; two thin components wrap them.

| Piece | Role |
|---|---|
| `gl-context.ts` | Creates the WebGL2 context and probes the GPU: name, timer queries, float render targets |
| `shader.ts` | `PendingShaderProgram` starts a compile and link without blocking and is polled until the driver is done (`KHR_parallel_shader_compile`); errors quote the failing source line. `ShaderProgram.setAll()` ignores uniforms a shader doesn't declare |
| `fullscreen-pass.ts` | The full-screen vertex stage every surface draws with |
| `frame-timer.ts` | CPU and GPU frame time (`EXT_disjoint_timer_query_webgl2`), with p95 and worst over a 120-frame ring |
| `resolution-scaler.ts` | Dynamic resolution between 45 % and 100 % in 5 % steps, starting at 75 % after a 30-frame warm-up. With a GPU timer it keeps GPU time under 75 % of the frame interval; without one it counts dropped frames against the measured refresh rate, probes upward, and backs off (8 s, doubling to 64 s) when a probe brings drops back |
| `render-loop.ts` | The rAF driver. It keeps three separate conditions (the owner hasn't parked it, the canvas is in view, the page is visible) and runs only when all three allow it; it can also freeze its clock while the picture is held, and skip refreshes that come too soon |
| `motion-preference.ts` | Play or pause: the visitor's choice from the HUD button, otherwise `prefers-reduced-motion`. It saves the choice in `localStorage.motion`, but only when it differs from the system default |
| `shader-surface.ts` | One full-screen fragment pass with all of the above, plus resize handling and context-loss recovery |
| `color.ts`, `palette.ts` | CSS colour parsing; `readPalette()` turns the `--gfx-*` tokens into linear-space uniforms |
| `shaders/` | `common.glsl.ts` (hashes, value noise with derivatives, eroded and ridged fBm, ACES, dithering), `hero-terrain.frag.ts`, `contour-field.frag.ts` |

**Startup.** The page never waits for the renderer:

1. The stage's CSS background is a still of the terrain's first frame (`public/stage/`, one per theme, with a narrower pair for portrait screens). It's there from the first paint.
2. Once the browser is idle, the terrain surface starts and its shader builds in the background. The surface draws nothing until the program is ready.
3. The first frame fades in over the still, and the HUD comes with it. The camera starts at `SCENE_START_S`, the moment the still shows.
4. After that, or as soon as the reader scrolls down, the contour field builds its own shader.

`npm run render:stage` renders the stills. Run it after changing the terrain shader, the `--gfx-*` palette or `SCENE_START_S`, or the fade will show a jump.

**Frame rate.** Displays up to 100 Hz draw every refresh. Faster ones draw every second or third, 60 to 85 fps, because a slow camera gains nothing from more. The fullscreen renderer draws every refresh.

**Two surfaces.**

- **The terrain** is a raymarched, eroded heightfield. Every height query goes through one function: a broad noise tap bends the ranges and adds crest lines, then eroded fBm adds the detail. Valleys below `WATER_LEVEL` flood with a plane that mirrors the sky.
  - Dark theme: a violet-hour dusk.
  - Light theme: a pastel dawn.
  - The two themes are separate lighting setups blended by `uTheme`, not one image filtered.
- **The contour field** runs behind the content sections once the reader leaves the hero. It's a drifting survey map, eleven noise taps a pixel at a fixed 70 % scale, drawn as premultiplied ink over the CSS page background.

**Palette.** All scene colour comes from these tokens in `src/styles.scss`. The shaders never hardcode a hue.

| Token | Dark | Light | Drives |
|---|---|---|---|
| `--gfx-sky-zenith` | `#0b1233` | `#a9b6f2` | Sky overhead; cool fill on up-facing rock |
| `--gfx-sky-horizon` | `#3b2a78` | `#ece6fb` | Horizon haze, the distance fog, the fill on vertical faces |
| `--gfx-sky-glow` | `#f472b6` | `#f7b8d2` | Glow around the sun, cloud rims, rock rim light, relief tint in the field |
| `--gfx-sun` | `#ffc89a` | `#fff1dc` | Sun disk and key light |
| `--gfx-rock-low` / `-high` | `#1a2147` / `#8b7c85` | `#ada1d4` / `#f1ebe5` | Rock albedo from valley floor to ridge |
| `--gfx-rock-strata` | `#b56f7e` | `#e9b9c9` | Sediment bands on steep faces |
| `--gfx-mist` | `#4b3fb0` | `#f1ecfb` | Valley mist |
| `--gfx-ink` / `-alt` | accent-alt / `#f9a8d4` | accent / `#a23b72` | Contour ink from low to high ground, in the hero and the field |

How the frame divides the colour: warm toward the sun, cool away from it and in the distance. The key light is warm and the sky fill cool, so lit ridges and shadowed faces separate by hue as well as by value. `palette.ts` keeps its fallbacks in step with the tokens; change both together.

**Cost and quality.** `uQuality = (renderScale − 0.45) / 0.55` sets the cost knobs:

- march steps scale from 56 to 150, shadow steps from 6 to 20, and terrain detail octaves from 5 to 7 (plus the broad warp/crest tap, so a full-quality height query is 8 noise taps, as in the original field);
- shadows switch off below 0.3, mist below 0.25, and clouds below 0.35.

**Play, pause and reduced motion.** The HUD's play/pause button decides whether the scene moves. WCAG 2.2.2 asks for one on anything that moves by itself for more than 5 s.

- **Default.** Until the visitor presses the button, `prefers-reduced-motion` decides: paused under `reduce`, playing otherwise. A change of the system setting at runtime is followed.
- **The visitor's choice** wins once made. It is stored only when it differs from the system default, so pausing and playing again leaves nothing behind.
- **Paused**, both surfaces hold their picture:
  - the clock stops, and pointer and scroll no longer move the camera or the map;
  - a frame is drawn only on start, resize, context restore, a quality-lock change, or a change in the uniform values (a theme switch, say);
  - playing again continues from the same frame, with no jump.
- **The HUD**, while paused, reads "paused" ("reduced motion" too when that's the cause), dims its graph and redraws only when stats arrive.
- **The name scramble** doesn't run under `reduce` either way.
- **Windows** reports `reduce` whenever "Animation effects" is off (Settings › Accessibility › Visual effects). If the hero is frozen on a dev machine, check that setting first.

**Parking.** The terrain parks once the reader is past 1.35 viewport heights. The field runs only while the veil is visible. Parking (the caller's intent), the canvas being in view and tab visibility are separate conditions; all three must allow a frame.

**Fallback.** When WebGL2 is missing or a shader fails to compile, the still simply stays. The hero copy is legible either way.

### Platform guards

The app is prerendered, so all browser access is guarded with `isPlatformBrowser(PLATFORM_ID)` or `typeof window !== 'undefined'`. On the server, Projects and Experience skip their fetch. That's why the prerendered HTML contains real translated copy but **no projects or experience entries**.

## Backend: Pages Functions

File-based routing: `functions/api/<name>.js` handles `/api/<name>`. `_middleware.js` runs before every `/api/*` request.

| Endpoint | Auth | Behaviour |
|---|---|---|
| `GET /api/session` | public | `{ authenticated, username }`, read from the `auth` cookie |
| `POST /api/login` | public, needs a Turnstile token | Checks the token with Turnstile `siteverify`, looks up `user:<username>` in KV, `bcrypt.compare`s the password, and sets the `auth` cookie |
| `POST /api/logout` | a valid cookie (the middleware requires one) | Clears the cookie |
| `GET /api/posts`, `GET /api/posts?id=` | public | Lists posts (`ORDER BY created_at DESC`) or returns one. `tags` and `images` are parsed from JSON |
| `POST`, `PUT`, `DELETE /api/posts` | JWT | Create; update (by `id` in the body); delete (by `?id=`) |
| `POST /api/visit` | public | Adds to the daily totals in `stats` and always answers 204. Ignores bots, other origins, branch previews and the signed-in owner |
| `GET /api/stats?days=` | JWT | The totals of the last 7, 30, 90 or 365 days, and of as many days before them |
| `POST /api/imagekit-auth` | JWT | Returns `{ token, signature, expire }` (HMAC-SHA1 with `IMAGEKIT_PRIVATE_KEY`) for a direct browser upload |
| `GET /api/admin` | JWT | Sample protected endpoint; the UI doesn't use it |

### Authentication

```mermaid
sequenceDiagram
  participant B as Browser (Dashboard modal)
  participant T as Turnstile
  participant L as /api/login
  participant K as KV USERS
  B->>T: render widget (site key in login.component.ts)
  T-->>B: token
  B->>L: POST username, password, turnstile token
  L->>T: siteverify(TURNSTILE_SECRET, token)
  L->>K: get user:username
  L->>L: bcrypt.compare, then sign HS256 JWT with exp in 1 h
  L-->>B: Set-Cookie auth=JWT (HttpOnly, Secure, SameSite=Strict, Max-Age=3600)
  B->>B: dispatch auth:login, then GET /api/session, then show the editor
```

- JWTs are hand-rolled on WebCrypto (`signJWT`/`verifyJWT` in `login.js`): HS256 with only `username` and `exp` claims. There's no server-side session list, so logging out only deletes the cookie.
- **Middleware.** It lets through the public prefixes (`/api/login`, `/api/session`, a list of page paths), static-file extensions and every `GET /api/posts*`. Everything else needs a valid cookie. `posts.js` and `imagekit-auth.js` check the token again themselves.
- **Admin users** are KV entries `user:<name>` → bcrypt hash, made with `node scripts/gen.js '<password>'` (see DEVELOPMENT.md).

### Configuration and secrets

| Name | Kind | Where it's set |
|---|---|---|
| `PORTFOLIO` | D1 binding (database `portfolio`) | `wrangler.toml` |
| `USERS` | KV binding | `wrangler.toml` |
| `JWT_SECRET` | secret | Cloudflare Pages environment variables; `.dev.vars` locally |
| `TURNSTILE_SECRET` | secret | same |
| `IMAGEKIT_PRIVATE_KEY` | secret | same |
| Turnstile site key | public | hardcoded in `login.component.ts` |
| ImageKit public key and URL endpoint | public | hardcoded in `imagekit.service.ts` |

## Data model

Two tables. `stats` (`migrations/0002_create_stats.sql`) holds daily totals for the Dashboard: `day` (in Belgrade), `kind`, `name`, `n`. No row describes a visitor. For `visitor`, `name` is how many days a browser was away before its first visit of that day (366 for a new one; the browser keeps only the date, in `localStorage.visited`). A browser is new to a period when it was away longer than the period had lasted, so unique visitors can be counted for any range without an id. `unique/<kind>` rows do the same for everything else, with the days in front of the name (`unique/action`, `012/github`); `unique/any` is any project or any click.

`posts` is defined in `migrations/0001_create_posts.sql`. The same DDL is also copied into `functions/db/init_posts.sql` and inlined in `posts.js` (`initializeDatabase`, which runs on every request).

| Column | Type | Notes |
|---|---|---|
| `id` | INTEGER PK AUTOINCREMENT | |
| `title` | TEXT NOT NULL | |
| `description` | TEXT | Markdown |
| `tags` | TEXT | JSON array of strings |
| `images` | TEXT | JSON array of URLs: uploaded to ImageKit from the Dashboard, which makes the smaller sizes. A URL from anywhere else is used as it is |
| `category` | TEXT | `'project'` or `'experience'`, not enforced |
| `created_by`, `updated_by` | TEXT | Username taken from the JWT |
| `pinned` | INTEGER | Place among the pinned projects, lowest first; NULL when not pinned (`0003_pin_posts.sql`). `PUT` without it leaves it alone |
| `created_at`, `updated_at` | INTEGER | Epoch **seconds**; `created_at` can be edited and doubles as the display date |

The frontend type is `BlogPost` in `blog.service.ts`.

## Build, prerender and hosting

- `npm run build` (`ng build`, production) writes:
  - `dist/arsen-portfolio-2025/browser/`: static files plus prerendered HTML. Nine routes are prerendered (`prerendered-routes.json`); the seven page routes `/`, `/about`, `/admin`, `/blog`, `/contact`, `/experience` and `/projects` each get an `index.html`, all byte-identical because there's no router outlet. `/cv` and `/resume` are redirects and produce no file.
  - `dist/arsen-portfolio-2025/server/`: the SSR bundle, unused in production.
- **Budgets:** the initial bundle warns at 500 kB and fails at 1 MB. Today it's about 687 kB raw, 180 kB over the wire. Component styles warn at 4 kB.
- **Hydration.** The browser keeps the prerendered DOM (`provideClientHydration(withEventReplay())`); clicks made before Angular is up are replayed. Two rules follow:
  - Don't change prerendered DOM before Angular has hydrated it. Directives that rewrite `innerHTML` do it after init.
  - `<app-contact>` has `ngSkipHydration`. In production Cloudflare's Email Address Obfuscation rewrites the address in the HTML, which preview URLs and local builds don't show. Any other component that prints an email address needs the same.
- **Theme before paint.** `index.html` carries `data-theme="dark"`, and an inline script switches it to a stored `light` before anything is drawn.
- **Fonts** are self-hosted in `public/fonts/`: three variable files, 40 kB together, subset to Latin plus the Serbian letters by `scripts/subset-fonts.py`. Text in another script falls back to a system font.
- **Cloudflare Pages:** project `krupanjac`, built by the Pages Git integration. The output directory is `pages_build_output_dir` in `wrangler.toml`. Every branch gets a preview at `<branch>.krupanjac.pages.dev`. There is no deploy workflow in this repo.
- `functions/index.js` serves `/` with `Cache-Control: no-transform`, which keeps Cloudflare's bot-detection script out of the page (deprecated APIs, Lighthouse best practices), and compresses it itself, because `no-transform` stops Cloudflare from doing so. It also switches off Email Address Obfuscation on `/`.
- `public/_redirects` has pass-through rules for static types, 301s for `/resume` and `/cv` to the PDF, and a SPA fallback `/* / 200`.
- **SEO files:**
  - `robots.txt` blocks AI crawlers and `/admin`.
  - `sitemap.xml` lists `/` and the PDF.
  - Open Graph and Twitter tags live in `src/index.html`; `og:image` is `favicon.ico`.

## Quality gates

| Gate | What it catches |
|---|---|
| `npm run check:i18n` | Locale parity, empty values, `{{param}}` mismatches, keys used but not defined |
| `npm run check:shaders` | GLSL compile and link errors, in real WebGL2 (headless Chrome, SwiftShader) |
| `npm run test:ci` | 175 Jasmine tests across 28 spec files, in headless Chrome: component smoke tests, the renderer engine (scaler, frame timer, render loop, colour parsing, uniform snapshots, the motion preference, and real-WebGL2 surfaces that go pending where WebGL2 is missing), the HUD, hero, nav and contact behaviour, and the palette. Specs use `provideTestDeps()` |
| `npm run build` | Template type checks (`strictTemplates`), budgets, and SSR-unsafe code (prerender runs in Node) |
| `npm run verify` | All four, in that order. CI (`.github/workflows/ci.yml`) runs it on every PR and on pushes to `master` |
| Claude Code hook | `.claude/hooks/post-edit.mjs` runs the i18n check after each edit |

There is no linter, formatter, e2e or visual test yet (ROADMAP DX-2, DX-7).

## History

- **2026-09/10, PR #8 ("rendering-first rebuild"):**
  - Replaced the 2D star-field background and its D/C/S/click play mode with the WebGL2 renderer and the fullscreen renderer mode.
  - Added the type system (Space Grotesk, IBM Plex Sans, JetBrains Mono), an inkier dark palette, and redesigned nav, home, about and contact, with designed empty states.
  - Before merging, its review findings (ROADMAP Phase 1, R8-1 to R8-8) were fixed, and the scene was moved onto the `--gfx-*` palette.
- **2026-10, PR #9:** added the agent harness (`AGENTS.md`, these docs, `npm run verify`, CI).
