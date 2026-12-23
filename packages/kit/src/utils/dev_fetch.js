// Vite and the SSR runtime evaluate separate copies of this module.
const key = Symbol.for('sveltekit.dev_fetch');

/** @typedef {typeof globalThis.fetch} Fetch */
/**
 * @typedef {{
 *   dev?: Fetch;
 *   runtime?: Fetch;
 *   wrappers: WeakMap<Fetch, Fetch>;
 * }} FetchState
 */

export function get_fetch_state() {
	const globals = /** @type {typeof globalThis & { [key]?: FetchState }} */ (globalThis);
	return (globals[key] ??= { wrappers: new WeakMap() });
}

/**
 * Map each Kit wrapper to its Vite URL checker, without retaining the
 * wrapper or mistaking a third-party proxy for one of our own wrappers.
 * @param {Fetch} wrapper
 */
export function set_dev_fetch(wrapper) {
	const state = get_fetch_state();
	if (state.dev) state.wrappers.set(wrapper, state.dev);
	globalThis.fetch = wrapper;
	return wrapper;
}
