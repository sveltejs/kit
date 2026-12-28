---
'@sveltejs/adapter-bun': patch
---

perf: keep static files smaller than 1 MiB in memory once they have been requested, up to 64 MiB in total
