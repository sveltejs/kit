## param_matcher_missing

> No matcher found for parameter `%name%`

> No matcher found for parameter `%name%` in `%file%`

A route uses a parameter such as `[param=matcher]`, but no matcher with that name exists. Matchers are declared in `src/params.js` (or `src/params.ts`, or the file configured by [`files.params`](https://svelte.dev/docs/kit/@sveltejs-kit-vite#files)) by exporting `params` from `defineParams`:

```js
/// file: src/params.js
import { defineParams } from '@sveltejs/kit/params';

export const params = defineParams({
	integer: (param) => (/^\d+$/.test(param) ? Number(param) : undefined)
});
```

See [matching](https://svelte.dev/docs/kit/advanced-routing#Matching).

## params_export_missing

> `%file%` does not export `params` from `defineParams`

The params file must export an object called `params`, created with `defineParams`, that contains your [matchers](https://svelte.dev/docs/kit/advanced-routing#Matching):

```js
/// file: src/params.js
import { defineParams } from '@sveltejs/kit/params';

export const params = defineParams({
	integer: (param) => (/^\d+$/.test(param) ? Number(param) : undefined)
});
```
