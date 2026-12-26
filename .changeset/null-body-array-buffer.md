---
'@sveltejs/kit': patch
---

fix: hydrate pages whose universal `load` calls `response.arrayBuffer()` on a response with a null body status
