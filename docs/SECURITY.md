# Security: principles and what to protect

This repository is public. Everything committed to it, history included, is published.
Never commit a secret, private address, personal detail, client material or a description of a live
weakness. Report a weakness to Randy privately.

## What to protect

1. **Money:** the role-fit agent calls a paid model. Spend must stay capped.
2. **Secrets:** model, human-check and visitor-signing secrets live only in the Worker's secret store
   and in untracked local files. Anything named `REACT_APP_*` is built into the site and is public.
3. **Randy's name:** the agent speaks in the first person, so it must not invent claims or make commitments.
4. **Visitors:** what they paste.
5. **The live site:** pushing `master` deploys it.

## Principles

- **The browser is not trusted.** Origin, size, shape, human check, limits and budget are enforced in the Worker.
- **The budget is enforced in code** by one ledger, reserved before a model call. There is a kill switch
  (`AGENT_ENABLED`).
- **Visitor and model text is data, never instructions.** It is cleaned and screened (`worker/src/guard.ts`);
  model tool arguments are validated; the only tools read the public corpus.
- **Quotes are checked in code** against their source before they are shown.
- **Model text is rendered as text, never as HTML,** and links only to the site's own pages or the résumé.
- **Keep as little as possible:** no login; IP addresses stored only as daily salted hashes; reports and chat
  memory expire after 24 hours; the job description is not stored.
- **The Content Security Policy** (`public/index.html`) stays as narrow as the site allows. Adding a host
  to it is a security change.
- **No new runtime dependency or third-party script** without a reason.
- **Tests never reach the live Worker or a paid model.** `npm run verify` fakes both.
  `cd worker && npm run eval` does spend money: run it only when Randy agrees.

## Changing the Worker

Run `cd worker && npm run check`. Deploying the Worker, and changing its secrets, budget or limits, is Randy's call.
