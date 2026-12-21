---
"@sveltejs/package": major
---

breaking: require Svelte 5+ and TypeScript 7.1+ for transpilation and declaration generation

Update `package.json` entry points to use `dist/src` for runtime files and `dist/types` for declarations. For direct component exports, change `./dist/Foo.svelte.d.ts` to `./dist/types/Foo.d.svelte.ts`.

`svelte-package` no longer reads SvelteKit's `files.lib` or `alias` options. Use `--input` for custom library directories and `package.json` subpath imports instead of `$lib` and custom aliases.

`svelte-package` no longer runs preprocessors or supports custom component extensions. It copies `.svelte` files unchanged apart from import rewrites.

Generated declarations now take precedence over handwritten declarations at the same path. Use a different filename for custom declarations or pass `--no-types` to publish only handwritten declarations.
