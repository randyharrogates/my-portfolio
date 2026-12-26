# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm start          # Start dev server at http://localhost:3000
npm test           # Run tests (interactive watch mode)
npm test -- --watchAll=false       # Run them once
npm test -- --testPathPattern=App  # Run a single test file
npm run build      # Production build (outputs to build/)
npm run deploy     # Build and deploy to GitHub Pages (runs predeploy first)
```

## Before you change anything

- **What it must do:** `docs/PRODUCT.md` · **how it should look:** `docs/DESIGN.md` · **security:** `docs/SECURITY.md`. This repo is public.
- **Prove it works:** `npm run verify` (skill: `.claude/skills/verify`). It also fails when the site gets slower or larger. Look at its pictures.
- **Branches:** work branch → `staging` → `master`. Randy tests on `staging`. `master` moves only when Randy asks, because pushing it deploys the live site.
- **Handing over:** commit on your branch (Conventional Commits) and hand it to Jarvis, who has it reviewed afresh and pushes to `staging`.

## Deployment

This site is deployed to GitHub Pages at https://randyharrogates.github.io/my-portfolio.

- Primary deployment: GitHub Actions workflow (`.github/workflows/deploy.yml`) triggers on push to `master`, builds the app, and deploys via `actions/deploy-pages`
- Manual deployment: `npm run deploy` uses `gh-pages` package to push `build/` to the `gh-pages` branch

## Architecture

React 19 + TypeScript, Create React App, React Router 6 with `HashRouter` (GitHub Pages has no server-side routing). Routes are in `src/App.tsx`.

- **Main site:** `src/site/`, styles in `site.css`, project content in `data.ts`. A new page is a `<Route>` inside the `SiteLayout` route.
- **`/blog`:** the older terminal look (`src/App.css`, `src/pages/Blog.tsx`). **`/hall`:** 3D, in `src/landing/`. **Role-fit agent:** `worker/`.
- **Résumé:** written in `resume.tex`. After an edit: `tectonic resume.tex && cp resume.pdf public/Resume.pdf`.
- `public/index.html` sets `<base href="/my-portfolio/">`.
- **Coding rules** (React, TypeScript, assets, tests, accessibility): `.claude/docs/CODING_STANDARDS.md`.

## Where content lives

- `src/site/data.ts` feeds the main site and the role-fit agent's corpus (`worker/corpus/build.ts`).
- `src/data/portfolio.ts` feeds the Hall's holograms, and the older pages and workstation scene that no route shows.
- Edit content in these files, never copy it into a component.

## The Hall

Read `docs/HALL.md` before any `/hall`, Blender or landmark work: the graphics pipeline, quality bar, palettes, water and river rules, and what is not built yet.

## Ambient 3D Background

A subtle slow-drifting agent graph sits behind `/blog` (`AmbientCanvas` mounted in `App.tsx`). Lazy-loaded via `React.lazy` so the R3F core ships as a separate chunk and doesn't block first paint. The graph is `pointer-events: none` and decorative only — it doesn't intercept clicks and isn't interactive. On mobile the terminal window covers most of the viewport, so the canvas is largely hidden behind it; that is accepted.

- DPR clamped to `[1, 1.25]` (and `[1, 1]` on low-power devices: `navigator.hardwareConcurrency < 4` or `max-width: 800px`)
- `frameloop="never"` when the tab is hidden (Visibility API) or `prefers-reduced-motion: reduce` is set
- No post-processing, no shadows, no bloom — cheap geometry only

## Content rules

What the site may and may not say is kept privately by Randy. Ask before editing copy, timeline, project pages or the résumé. `src/data/portfolio.ts` must match those notes, never the reverse.
