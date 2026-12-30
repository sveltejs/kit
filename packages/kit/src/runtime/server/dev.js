const symbol = Symbol.for('sveltekit.global_state');
const state = /** @type {Record<symbol, any>} */ (
	/** @type {Record<symbol, unknown>} */ (/** @type {unknown} */ (globalThis))[symbol] ??= {}
);

/**
 * Persist a value across dev server reloads, in case a freshly-invalidated module
 * reads global state that is not set until a request is handled
 * @param {symbol} key
 * @param {any} value
 */
export function save(key, value) {
	state[key] = value;
}

/**
 * Restore a value after a dev server reload
 * @param {symbol} key
 */
export function restore(key) {
	return state[key];
}

/**
 * The state of the page that is being rendered. Only used in webcontainers, where the request
 * store is unreliable after an `await` but requests are handled one at a time
 * @type {import('types').RequestState | null}
 */
export let active_render = null;

/** @param {import('types').RequestState | null} state */
export function set_active_render(state) {
	active_render = state;
}
