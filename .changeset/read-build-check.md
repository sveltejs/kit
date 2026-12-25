---
'@sveltejs/kit': patch
---

fix: don't fail the build when `read` from `$app/server` is used with an adapter that can't tell whether it is supported, such as `adapter-auto` outside a supported environment
