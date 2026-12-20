---
"@sveltejs/package": major
---

breaking: split the output into `dist/src` and `dist/types` and require TypeScript 7.1 or newer for transpilation and declaration generation

`svelte-package` now writes components, JavaScript and assets to `dist/src` and declarations and their maps to `dist/types`. Update all entry points in `package.json`, including the root export. For example, use `./dist/src/index.js` for `svelte` or `default` and `./dist/types/index.d.ts` for `types`.

The Svelte content mapper generates `Foo.d.svelte.ts` for `Foo.svelte`. Change direct component exports from `./dist/Foo.svelte.d.ts` to `./dist/types/Foo.d.svelte.ts`. Declarations for `.svelte.js` modules keep their filenames.

Generated declarations now take precedence over handwritten files at the same path. To publish custom types, give them a different filename and point the `types` condition in `package.json` at it, or pass `--no-types` to disable generation.

If you use `svelte-preprocess` to transpile TypeScript, switch to `vitePreprocess({ script: true })` from `@sveltejs/vite-plugin-svelte`, or omit script preprocessing if you only use type-only syntax with Svelte 5.
