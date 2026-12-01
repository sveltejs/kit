---
'@sveltejs/adapter-node': minor
'@sveltejs/adapter-bun': minor
---

feat: support `paths.origin` being an array. Requests are accepted from every listed origin, and `event.url.origin` is always the first one
