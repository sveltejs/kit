---
'@sveltejs/kit': patch
---

perf: don't serialize `load` data that is never sent to the browser because of `csr = false`
