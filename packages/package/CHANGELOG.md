# @sveltejs/package

## 4.0.1

### Patch Changes

- fix: depend on TypeScript directly so `svelte-package` works in projects that use TypeScript 6 for `typescript-eslint` ([#18100](https://github.com/sveltejs/kit/pull/18100))

## 4.0.0

### Major Changes

- breaking: require Node.js `^24.22.0 || >=26.9.0`, Svelte 5+ and TypeScript 7.1+ even with `--no-types` ([#18093](https://github.com/sveltejs/kit/pull/18093))
  
  The new Node.js minimum ensures watch mode picks up edits after atomic saves on Linux. It only applies to running `svelte-package`, not to consuming a packaged library.
  
  Update `package.json` entry points to use `dist/src` for runtime files and `dist/types` for declarations. For direct component exports, change `./dist/Foo.svelte.d.ts` to `./dist/types/Foo.d.svelte.ts`.
  
  Use the `svelte` export condition for component libraries. `svelte-package` no longer checks the legacy top-level `svelte` field. It now always rewrites relative TypeScript extensions in runtime imports and static `import.meta.glob` patterns, regardless of `tsconfig.json` settings.
  
  `svelte-package` no longer reads SvelteKit's `files.lib` or `alias` options. Use `--input` for custom library directories and `package.json` subpath imports instead of `$lib` and custom aliases.
  
  `svelte-package` no longer runs preprocessors or supports custom component extensions. It copies `.svelte` files unchanged apart from import rewrites.
  
  The build now fails if a generated declaration would overwrite a handwritten one. Use a different filename for custom declarations or pass `--no-types` to publish only handwritten declarations.

## 3.0.3

### Patch Changes

- fix: remove transformed output files when sources are deleted in watch mode ([#17519](https://github.com/sveltejs/kit/pull/17519))

## 3.0.2

### Patch Changes

- chore(deps): update dependency chokidar to v6 ([#17514](https://github.com/sveltejs/kit/pull/17514))

- fix: exit after packaging when preprocessors leave resources running ([#17497](https://github.com/sveltejs/kit/pull/17497))

## 3.0.1

### Patch Changes

- fix: emit component types for the installed Svelte version, rather than the oldest one the `svelte` dependency range allows ([#17330](https://github.com/sveltejs/kit/pull/17330))

## 3.0.0

### Major Changes

- breaking: require Node 22 or newer ([#12548](https://github.com/sveltejs/kit/pull/12548))

### Minor Changes

- feat: warn when using a `.server.` file or file inside a `server` directory without importing a server-only module ([#16266](https://github.com/sveltejs/kit/pull/16266))

- feat: transform import aliases into relative imports in files ([#16360](https://github.com/sveltejs/kit/pull/16360))

### Patch Changes

- chore: remove dependency on sade ([#16619](https://github.com/sveltejs/kit/pull/16619))

- chore: bump `svelte2tsx` to 0.7.59 ([#16745](https://github.com/sveltejs/kit/pull/16745))

- fix: rewrite `.ts` extensions in `import.meta.glob` patterns when `rewriteRelativeImportExtensions` is enabled ([#16776](https://github.com/sveltejs/kit/pull/16776))

- chore: replace private fs helpers with Node built-ins ([#16610](https://github.com/sveltejs/kit/pull/16610))

- chore: read the Svelte config via `@sveltejs/load-config` ([#17039](https://github.com/sveltejs/kit/pull/17039))

- chore: remove dependency on kleur ([#12548](https://github.com/sveltejs/kit/pull/12548))

- fix: import resolved peer dependencies as file URLs so project-relative resolution works on Windows ([#16618](https://github.com/sveltejs/kit/pull/16618))

- fix: emit declarations when the tsconfig lives above the package root ([#16568](https://github.com/sveltejs/kit/pull/16568))

- chore: bump `svelte2tsx` to 0.7.60 ([#16761](https://github.com/sveltejs/kit/pull/16761))

- fix: declare typescript as an optional peer dependency so svelte-package works under strict node-linkers ([#16073](https://github.com/sveltejs/kit/pull/16073))

## 3.0.0-next.8

### Patch Changes

- chore: read the Svelte config via `@sveltejs/load-config` ([#17039](https://github.com/sveltejs/kit/pull/17039))

## 3.0.0-next.7

### Patch Changes

- chore: bump `svelte2tsx` to 0.7.60 ([#16745](https://github.com/sveltejs/kit/pull/16745))

## 3.0.0-next.6

### Patch Changes

- chore: bump `svelte2tsx` to 0.7.59 ([#16745](https://github.com/sveltejs/kit/pull/16745))

## 3.0.0-next.5

### Major Changes

- breaking: require Node 22 or newer

### Minor Changes

- feat: warn when using a `.server.` file or file inside a `server` directory without importing a server-only module

- feat: transform import aliases into relative imports in files

### Patch Changes

- chore: remove dependency on sade

- chore: replace private fs helpers with Node built-ins ([#16610](https://github.com/sveltejs/kit/pull/16610))

- chore: remove dependency on kleur

- fix: import resolved peer dependencies as file URLs so project-relative resolution works on Windows

- fix: emit declarations when the tsconfig lives above the package root

- fix: declare typescript as an optional peer dependency so svelte-package works under strict node-linkers

## 3.0.0-next.4

### Patch Changes

- chore: remove dependency on sade ([#16619](https://github.com/sveltejs/kit/pull/16619))

- fix: import resolved peer dependencies as file URLs so project-relative resolution works on Windows ([#16618](https://github.com/sveltejs/kit/pull/16618))

- fix: emit declarations when the tsconfig lives above the package root ([#16568](https://github.com/sveltejs/kit/pull/16568))

## 3.0.0-next.3

### Minor Changes

- feat: transform import aliases into relative imports in files ([#16360](https://github.com/sveltejs/kit/pull/16360))

## 3.0.0-next.2

### Minor Changes

- feat: warn when using a `.server.` file or file inside a `server` directory without importing a server-only module ([#16266](https://github.com/sveltejs/kit/pull/16266))

## 3.0.0-next.1
### Patch Changes


- fix: declare typescript as an optional peer dependency so svelte-package works under strict node-linkers ([#16073](https://github.com/sveltejs/kit/pull/16073))

## 3.0.0-next.0
### Major Changes


- breaking: require Node 22 or newer ([#12548](https://github.com/sveltejs/kit/pull/12548))


### Patch Changes


- chore: remove dependency on kleur ([#12548](https://github.com/sveltejs/kit/pull/12548))

## 2.5.8
### Patch Changes


- chore: bump `svelte2tsx` dependency to support TypeScript 6 ([#15896](https://github.com/sveltejs/kit/pull/15896))

## 2.5.7
### Patch Changes


- chore(deps): update dependency chokidar to v5 ([#14986](https://github.com/sveltejs/kit/pull/14986))

## 2.5.6
### Patch Changes


- fix: transform `.ts` extensions to `.js` in import/export statements of Svelte files when using `rewriteRelativeImportExtensions` ([#14936](https://github.com/sveltejs/kit/pull/14936))

## 2.5.5
### Patch Changes


- fix: resolve aliases before transpiling for `rewriteRelativeImportExtensions` ([#14673](https://github.com/sveltejs/kit/pull/14673))

## 2.5.4
### Patch Changes


- fix: resolve more alias issues ([#14514](https://github.com/sveltejs/kit/pull/14514))

## 2.5.3
### Patch Changes


- fix: handle `import/export name, { ... }` when resolving aliases ([#14462](https://github.com/sveltejs/kit/pull/14462))

## 2.5.2
### Patch Changes


- fix: handle `import/export * (as ...)` when resolving aliases ([#14433](https://github.com/sveltejs/kit/pull/14433))


- fix: prevent false-positive alias replacement ([#14433](https://github.com/sveltejs/kit/pull/14433))

## 2.5.1
### Patch Changes


- fix: better alias resolution ([#14413](https://github.com/sveltejs/kit/pull/14413))

## 2.5.0
### Minor Changes


- feat: add `--preserve-output` flag to prevent deletion of the output directory before packaging ([#13055](https://github.com/sveltejs/kit/pull/13055))

## 2.4.1
### Patch Changes


- chore: add `.git` to the end of `package.json` repository url ([#14134](https://github.com/sveltejs/kit/pull/14134))

## 2.4.0
### Minor Changes


- feat: support svelte.config.ts ([#13935](https://github.com/sveltejs/kit/pull/13935))
  
  > **NOTE**
  >
  > Your runtime has to support importing TypeScript files for `svelte.config.ts` to work.
  > In Node.js, the feature is supported with the `--experimental-strip-types` flag starting in Node 22.6.0 and supported without a flag starting in Node 23.6.0.

## 2.3.12
### Patch Changes


- fix: handle non-semver-style dependency versions ([#13925](https://github.com/sveltejs/kit/pull/13925))

## 2.3.11
### Patch Changes


- fix: handle missing package.json gracefully ([#13691](https://github.com/sveltejs/kit/pull/13691))

## 2.3.10
### Patch Changes


- chore: update to chokidar 4.0.3 ([#13381](https://github.com/sveltejs/kit/pull/13381))

## 2.3.9
### Patch Changes


- chore: bump `svelte2tsx` dependency for more up-to-date `d.ts` output ([#8843](https://github.com/sveltejs/kit/pull/8843))


- fix: adjust declaration map paths ([#8843](https://github.com/sveltejs/kit/pull/8843))

## 2.3.8
### Patch Changes


- fix: resolve aliases more robustly ([#13351](https://github.com/sveltejs/kit/pull/13351))

## 2.3.7
### Patch Changes


- docs: update URLs for new svelte.dev site ([#12857](https://github.com/sveltejs/kit/pull/12857))

## 2.3.6
### Patch Changes


- docs: demonstrate sv migrate over prior commands ([#12840](https://github.com/sveltejs/kit/pull/12840))

## 2.3.5
### Patch Changes


- fix: use input tsconfig when calling emitDts ([#12612](https://github.com/sveltejs/kit/pull/12612))


- chore(deps): update dependency chokidar to v4 ([#12671](https://github.com/sveltejs/kit/pull/12671))

## 2.3.4
### Patch Changes


- chore: configure provenance in a simpler manner ([#12570](https://github.com/sveltejs/kit/pull/12570))

## 2.3.3
### Patch Changes


- chore: package provenance ([#12567](https://github.com/sveltejs/kit/pull/12567))

## 2.3.2

### Patch Changes

- chore: add keywords for discovery in npm search ([#12330](https://github.com/sveltejs/kit/pull/12330))

## 2.3.1

### Patch Changes

- fix: don't strip `lang="ts"` tag in Svelte 5 ([#12080](https://github.com/sveltejs/kit/pull/12080))

## 2.3.0

### Minor Changes

- feat: add option to specify the tsconfig/jsconfig ([#11698](https://github.com/sveltejs/kit/pull/11698))

## 2.2.7

### Patch Changes

- chore: update chokidar to 3.6.0 ([#11811](https://github.com/sveltejs/kit/pull/11811))

## 2.2.6

### Patch Changes

- chore: bump svelte2tsx dependency to support generating types for `.svelte.js/ts` files ([#11619](https://github.com/sveltejs/kit/pull/11619))

## 2.2.5

### Patch Changes

- fix: improve warning when encountering import.meta.env ([#11440](https://github.com/sveltejs/kit/pull/11440))

## 2.2.4

### Patch Changes

- chore: update primary branch from master to main ([`47779436c5f6c4d50011d0ef8b2709a07c0fec5d`](https://github.com/sveltejs/kit/commit/47779436c5f6c4d50011d0ef8b2709a07c0fec5d))

## 2.2.3

### Patch Changes

- fix: overwrite nodenext option when transpiling ([#11092](https://github.com/sveltejs/kit/pull/11092))

## 2.2.2

### Patch Changes

- fix: prevent crash on errors in watch mode ([#10628](https://github.com/sveltejs/kit/pull/10628))

## 2.2.1

### Patch Changes

- fix: delay emptying `dist/` folder ([#10514](https://github.com/sveltejs/kit/pull/10514))

## 2.2.0

### Minor Changes

- feat: use Svelte 4 typings when packaging if dependencies allow it ([#10328](https://github.com/sveltejs/kit/pull/10328))

## 2.1.0

### Minor Changes

- feat: support Svelte 4 ([#10225](https://github.com/sveltejs/kit/pull/10225))

## 2.0.2

### Patch Changes

- fix: don't emit false positive export condition warning ([#9109](https://github.com/sveltejs/kit/pull/9109))

## 2.0.1

### Patch Changes

- fix: print version when running `svelte-package --version` ([#9078](https://github.com/sveltejs/kit/pull/9078))

## 2.0.0

### Major Changes

- breaking: remove `package.json` generation and package options from `svelte.config.js`. New default output directory is `dist`. Read the migration guide at https://github.com/sveltejs/kit/pull/8922 to learn how to update ([#8922](https://github.com/sveltejs/kit/pull/8922))

## 1.0.2

### Patch Changes

- chore: update svelte2tsx ([`50a3c5a6`](https://github.com/sveltejs/kit/commit/50a3c5a6d1282c64422e80fe19b352c14e41c853))

## 1.0.1

### Patch Changes

- fix: explicitly mark Node 17.x as not supported ([#8174](https://github.com/sveltejs/kit/pull/8174))

## 1.0.0

### Major Changes

First major release, see below for the history of changes that lead up to this.
Starting from now all releases follow semver and changes will be listed as Major/Minor/Patch

## 1.0.0-next.6

### Patch Changes

- feat: warn if svelte not found in dependencies or peerDependencies ([#7685](https://github.com/sveltejs/kit/pull/7685))

## 1.0.0-next.5

### Patch Changes

- fix check for undefined on application/ strip ([#6932](https://github.com/sveltejs/kit/pull/6932))

## 1.0.0-next.4

### Patch Changes

- fix: don't strip `type="application/.."` tags ([#6887](https://github.com/sveltejs/kit/pull/6887))

## 1.0.0-next.3

### Patch Changes

- feat: Support aliases set through `kit.alias` ([#6350](https://github.com/sveltejs/kit/pull/6350))

## 1.0.0-next.2

### Patch Changes

- breaking: require Node 16.14 ([#6388](https://github.com/sveltejs/kit/pull/6388))
