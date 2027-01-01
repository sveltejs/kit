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
 * The states of the renders that are currently running. A request store outlives its render, for
 * example in a `setTimeout` callback, so it can't tell if a component is still being rendered
 * @type {Set<import('types').RequestState>}
 */
export const active_renders = new Set();
