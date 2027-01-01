---
'@sveltejs/kit': patch
---

fix: don't fail the build when `inlineStyleThreshold` is set and a CSS `url(...)` or a static file name has an unescaped `%`
