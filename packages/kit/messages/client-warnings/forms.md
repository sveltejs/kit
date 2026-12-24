## enhance_action_deprecated

> `use:enhance` has been deprecated in favour of `{@attach enhance(...)}`

Svelte 5.62.0 has deprecated [actions](https://svelte.dev/docs/svelte/use) in favour of [attachments](https://svelte.dev/docs/svelte/@attach). Replace `use:enhance` with [`{@attach enhance()}`](https://svelte.dev/docs/kit/form-actions#Progressive-enhancement-enhance). If you customised the behaviour, pass the callback function as an argument to `enhance`:

```svelte
<form method="POST" {@attach enhance(callback)}>
```

## enhance_invalidate_all_deprecated

> The `update({ invalidateAll })` option has been deprecated in favour of `update({ refreshAll })`

The `invalidateAll` option of the `update` function passed to an [`enhance`](https://svelte.dev/docs/kit/form-actions#Progressive-enhancement-Customising-enhance) callback has been renamed to `refreshAll`, which also refreshes active remote functions. Replace `invalidateAll` with `refreshAll`.
