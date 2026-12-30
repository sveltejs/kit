# @sveltejs/adapter-server

## 0.3.0

### Minor Changes

- feat: add `createEnv` and parsers for environment variables to `@sveltejs/adapter-server/runtime` ([#18190](https://github.com/sveltejs/kit/pull/18190))

## 0.2.1

### Patch Changes

- fix: read the app's `package.json` from the Vite `root` instead of the working directory ([#17996](https://github.com/sveltejs/kit/pull/17996))

## 0.2.0

### Minor Changes

- feat: add `trailingSlashLocation` to `@sveltejs/adapter-server/runtime` ([#17861](https://github.com/sveltejs/kit/pull/17861))

### Patch Changes

- fix: percent-encode the `location` header of trailing-slash redirects for prerendered pages ([`1648ec3`](https://github.com/sveltejs/kit/commit/1648ec35d898e29e0e531c8bda4b0c4098ecf01c))

## 0.1.0

### Minor Changes

- feat: add `@sveltejs/adapter-server`, the building blocks shared by adapters that generate a standalone server ([#17308](https://github.com/sveltejs/kit/pull/17308))
