## typescript_unsupported

> Could not load TypeScript %version%: %details%

SvelteKit uses TypeScript to validate your `tsconfig.json`. It supports TypeScript 6, TypeScript 7.1 or later, and compatible `tsrs` releases, but could not use the API of the reported version. SvelteKit tries `typescript` first, then `tsrs`; if neither can be loaded, it continues as if TypeScript was not installed. Install a version of TypeScript that SvelteKit supports. In Bun, that is TypeScript 6, because the API of TypeScript 7 [doesn't work there yet](https://github.com/oven-sh/bun/issues/39747).
