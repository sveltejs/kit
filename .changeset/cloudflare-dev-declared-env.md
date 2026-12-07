---
'@sveltejs/adapter-cloudflare': patch
---

fix: only expose environment variables declared as text/json bindings or `secrets` in `cloudflare.config.ts`
