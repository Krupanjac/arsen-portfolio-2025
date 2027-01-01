# krupanjac.dev

Portfolio of **Arsen Đurđev**, software engineer. Live at **https://krupanjac.dev**.

An Angular 19 single-page site, prerendered and served by Cloudflare Pages. The hero is a flight over a procedural landscape, drawn by a small WebGL2 engine written for the site. A small Pages Functions API (D1 + KV) sits behind a private Dashboard used to edit the Projects and Experience entries. It comes in English and Serbian, with dark and light themes.

## Quick start

```bash
npm ci
npm start          # http://localhost:4200
npm run verify     # i18n check, unit tests, production build: what CI runs
```

Projects and Experience come from the API, which plain `ng serve` doesn't run. `npm run dev:full` runs both, with local data; see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#full-stack-locally).

## Scripts

| Script | What it does |
|---|---|
| `npm run dev:full` | The full stack: site on port 4200, with `/api` served by `wrangler pages dev` from local D1/KV |
| `npm run seed:local` | Resets the local D1/KV and prints a local admin login |
| `npm start` / `npm run dev` | UI-only dev server on port 4200 |
| `npm run build` | Production build and prerender into `dist/arsen-portfolio-2025/browser` |
| `npm run watch` | Development build in watch mode |
| `npm test` | Karma in watch mode (opens Chrome) |
| `npm run test:ci` | One headless test run |
| `npm run check:i18n` | Checks the `en`/`sr` translation catalogs against each other and against the code |
| `npm run check:shaders` | Compiles every shader in headless WebGL2, the terrain's included |
| `npm run render:shaders` / `bench:shaders` | Renders a frame of each `*.frag.ts` shader to `tmp/shader-renders/`, or compares shader versions' cost |
| `npm run render:stage` | Re-renders the hero stills and the share image from the terrain (needs a GPU) |
| `npm run verify` | Everything CI runs |
| `npm run d1:migrate` | `wrangler d1 migrations apply portfolio`; pass `-- --local` or `-- --remote` |
| `npm run serve:ssr:arsen-portfolio-2025` | Serves the SSR build with Node/Express (local only) |

## Documentation

- [AGENTS.md](AGENTS.md): commands, rules and the definition of done, for anyone changing the code, human or AI
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the frontend, the renderer, the API, the data and the hosting fit together
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): setup, the verify loop, the local full stack, secrets, deploys and content
- [docs/ROADMAP.md](docs/ROADMAP.md): known issues and the phased improvement plan
- [docs/CREDITS.md](docs/CREDITS.md): NASA's pictures of the Earth, fonts and logos

## Renderer

The hero is a river valley without end, generated on the GPU as the camera flies up it (`src/app/gfx/terrain/`). It passes through five landscapes, and the theme decides the hour: day in light, night in dark, with a sunset or a sunrise when you switch. Scrolling lifts the camera to a bird's-eye view, through the clouds and out to the Earth. Below the hero, a cheaper contour-field shader runs behind the content sections, and the terrain is parked once it is out of view.

It draws on every refresh of the display, pauses while the window is out of focus, and draws only the blocks of land the camera can see, each with as much detail as its distance deserves. [How it works](docs/ARCHITECTURE.md#the-terrain).

Under `prefers-reduced-motion` the scene is a still picture. On Windows, turning off "Animation effects" counts as reduced motion.

### Fullscreen mode

The **Fullscreen renderer** control under the tech stack hides the page and leaves only the renderer.

| Input | Effect |
|---|---|
| Pointer | Look around |
| `1` / `2` / `3` | Pin the internal resolution at 50 / 75 / 100 % |
| `A` | Hand resolution back to the dynamic scaler |
| `Esc` | Leave fullscreen |

### Structure

- `gfx/gl-context.ts`: context acquisition and capability probe
- `gfx/shader.ts`: compile and link, with the failing source line annotated
- `gfx/frame-timer.ts`: CPU time, GPU time via `EXT_disjoint_timer_query_webgl2`, p95 over a ring buffer
- `gfx/resolution-scaler.ts`: dynamic resolution, driven by GPU time when the timer query exists and by dropped frames against the measured refresh rate otherwise
- `gfx/render-loop.ts`: rAF driver that runs only while the owner, the IntersectionObserver, page visibility and window focus all allow it
- `gfx/frame-pacer.ts`: every refresh, or an even share of them when the frames keep coming late
- `gfx/motion-preference.ts`: still or moving, from `prefers-reduced-motion`
- `gfx/shader-surface.ts`: a canvas with all of the above wired in, drawing either one fragment shader or a whole scene
- `gfx/shaders/`: `common.glsl.ts` (noise, hashes, dithering), `contour-field.frag.ts`
- `gfx/terrain/`: the hero's scene
- `scripts/models/build.py`: the trees, houses, boats, deer and eagles, built in Blender

## Credits

The Earth at the end of the flight is NASA's: [Blue Marble](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/) by day (NASA Goddard Space Flight Center, image by Reto Stöckli) and [Black Marble 2016](https://science.nasa.gov/earth/earth-observatory/night-light-maps-open-up-new-applications-90008/) for the city lights (NASA Earth Observatory images by Joshua Stevens, using Suomi NPP VIIRS data from Miguel Román, NASA GSFC). NASA does not endorse this site. Files, changes, fonts and logos: [docs/CREDITS.md](docs/CREDITS.md).

## Stack

Angular 19 · TypeScript 5.7 · WebGL2 · Tailwind CSS 4 · ngx-translate · marked + DOMPurify · Cloudflare Pages + Functions · D1 · KV · ImageKit · Turnstile
