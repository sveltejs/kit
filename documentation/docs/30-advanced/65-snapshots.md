---
title: Snapshots
---

Ephemeral DOM state — like scroll positions on sidebars, the content of `<input>` elements and so on — is discarded when you navigate from one page to another.

For example, if the user fills out a form but navigates away and then back before submitting, or if the user refreshes the page, the values they filled in will be lost. In cases where it's valuable to preserve that input, you can take a _snapshot_ of DOM state, which can then be restored if the user navigates back.

To do this, call `snapshot` from `$app/navigation` during component initialization. It returns an object whose `current` property is the value that was saved:

```svelte
<!--- file: +page.svelte --->
<script>
	import { snapshot } from '$app/navigation';

	const saved = snapshot({ capture: () => comment });

	/** @type {string} */
	let comment = $derived(saved.current ?? '');
</script>

<form method="POST">
	<label for="comment">Comment</label>
	<textarea id="comment" bind:value={comment} />
	<button>Post comment</button>
</form>
```

When you navigate away from this page — including via [shallow routing](shallow-routing) — the `capture` function is called immediately before the page updates, and the returned value is associated with the current entry in the browser's history stack. If you navigate back, `saved.current` is the stored value. It is there before anything renders, so child components, `onMount` callbacks and transitions all see the page as you left it.

`saved.current` is `undefined` if there is nothing to restore. When you reload a server-rendered page it is also `undefined` during hydration, because the server doesn't have the value, and is set before `onMount` callbacks run. Use `$derived` rather than `$state`, so that your state is updated when that happens.

> [!NOTE] TypeScript can't infer the type of `comment` here, because `saved` and `comment` depend on each other. Declare it, as in the example.

To restore something that isn't state, such as how far an element is scrolled, use an [attachment](../svelte/@attach):

```svelte
<script>
	import { snapshot } from '$app/navigation';

	let { children } = $props();

	let sidebar;

	const saved = snapshot({ capture: () => sidebar.scrollTop });
</script>

<nav bind:this={sidebar} {@attach (node) => void (node.scrollTop = saved.current ?? 0)}>
	{@render children()}
</nav>
```

Snapshots must have a unique ID in order to survive across component remounts and page reloads. By default, this is generated from the stack trace when `snapshot(...)` is called, but you can also explicitly provide an `id` to (for example) keep snapshots stable across deployments, even if the stack trace differs because of changes to the source code, or to distinguish snapshots created via a shared wrapper function or in multiple instances of the same component:

```js
import { snapshot } from '$app/navigation';

let comment = '';

// ---cut---
const saved = snapshot({
	+++id: 'comment',+++
	capture: () => comment
});
```

If a component stays on the page during a navigation and there is no captured value to restore, such as when a new history entry is created, it keeps its state. That way, opening a modal with shallow routing doesn't clear the form behind it. To start afresh instead, pass `reset: true`, and `saved.current` becomes `undefined`.

You can also pass a `restore` callback, which is called with the captured value after [`afterNavigate`]($app-navigation#afterNavigate) callbacks, and a `reset` callback, which is called when there is no captured value to restore.

Captured values are serialized with [devalue](https://github.com/sveltejs/devalue), which handles JSON, objects such as `Date` and `Map`, and custom types specified in your [`transport`](hooks#transport) hook. The serialized data is persisted to `sessionStorage`, which allows the state to be restored when the page is reloaded, or when the user navigates back from a different site.

> [!NOTE] Avoid returning very large objects from `capture` — once captured, objects will be retained in memory for the duration of the session, and in extreme cases may be too large to persist to `sessionStorage`.

## export const snapshot

> [!LEGACY]
> Previously, snapshots were created by exporting a `snapshot` object with `capture` and `restore` methods from a `+page.svelte` or `+layout.svelte`. This form is deprecated in favour of the `snapshot` helper, which can be called from any component.

```svelte
<!--- file: +page.svelte --->
<script>
	let comment = $state('');

	/** @type {import('./$types').Snapshot<string>} */
	export const snapshot = {
		capture: () => comment,
		restore: (value) => comment = value
	};
</script>
```

Values captured this way are serialized as JSON, and shallow navigations do not capture them.
