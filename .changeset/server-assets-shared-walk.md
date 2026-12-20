---
'@sveltejs/kit': patch
---

perf: walk the server chunk graph once in `find_server_assets` instead of once per route, node and remote module
