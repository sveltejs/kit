---
'@sveltejs/adapter-cloudflare': major
---

breaking: only expose the bindings declared in `cloudflare.config.ts` through `env` and `$app/env/*` during `vite dev`, with the values the Worker receives
