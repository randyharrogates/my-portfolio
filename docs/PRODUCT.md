# Product: what the site must do

Randy Chan's portfolio. Static React site on GitHub Pages, plus one Cloudflare Worker for the role-fit agent.
The source of truth for routes is `src/App.tsx`, and for project content `src/site/data.ts`.

## Who it is for

Recruiters and hiring managers. They should see quickly that Randy fits the role, then open the résumé or
contact him. (Randy, 26 Dec 2026.)

## Pages (hash routed: `/#/…`)

| Route | Must do |
|---|---|
| `/` | Say who Randy is and link to the projects, résumé and GitHub. |
| `/work` | List every case study, grouped by theme; the theme filter is kept in the address (`?theme=`). |
| `/work/:id` | Show one case study. An unknown id goes to `/work`. |
| `/about` | Bio, how Randy works, career, links to the writing. |
| `/fit` | Role fit: paste a job description, watch the agents, get a report of exact quotes, then ask follow-ups. |
| `/resume` | Show the two résumé pages and link to `Resume.pdf`. |
| `/blog` | The posts, in the older terminal style. |
| `/hall` | Opt-in 3D Hall. Needs WebGPU; without it the visitor is sent to `/`. |

On every main page: navigation, the Ask palette (⌘K / Ctrl+K; curated answers with sources, no model call),
a light/dark switch, and the contact band (copy email, LinkedIn, the Hall).
Old addresses (`/projects`, `/projects/:slug`, `/skills`, `/contact`) redirect. They must keep working.

## Role fit

- The page works without the Worker: it says live runs are off and offers recorded runs, which cost nothing.
- Every claim in a report is an exact quote from a case study or the CV, checked in code, with its source. Gaps are shown.
- No login. Daily limits and a fixed monthly budget apply (`worker/wrangler.toml`); the page says when they are used up.
- The agent says it is an AI answering as Randy, and that nothing it says is a commitment.
- How it was planned and built: `docs/agent/PLAN.md` (its build log wins over its earlier sections).

## Content

- The site's wording and the résumé are Randy's. Do not edit them unless Randy asks.
- After changing `resume.tex`, rebuild the PDF (`CLAUDE.md`); the role-fit corpus is built by `worker/corpus/build.ts`.

## Proof

`npm run verify` checks the behaviour above on the built site. See `.claude/skills/verify/SKILL.md`.
