---
'@sveltejs/kit': patch
---

fix: allow server-side `fetch` to request URLs whose path contains an invalid percent-escape, on the same origin or another one
