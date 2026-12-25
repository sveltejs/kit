---
'@sveltejs/kit': patch
---

fix: only check whether the adapter supports `read` from `$app/server` during dev, since the build check missed uses in shared chunks
