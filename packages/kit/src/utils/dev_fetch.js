// Vite and the SSR runtime evaluate separate copies of this module.
const key = Symbol.for('sveltekit.dev_fetch');

/** @typedef {typeof globalThis.fetch} Fetch */
/**
 * @typedef {{
 *   dev?: Fetch;
 *   base?: Fetch;
 *   restarted?: boolean;
 * }} FetchState
 */

function get_state() {
	const globals = /** @type {typeof globalThis & { [key]?: FetchState }} */ (globalThis);
	return (globals[key] ??= {});
}

/**
 * Reset `fetch` for a new dev server, dropping everything that was added on top by
 * the previous one. The wrapper is only created once per process.
 * @param {(fetch: Fetch) => Fetch} create_wrapper
 */
export function reset_dev_fetch(create_wrapper) {
	const state = get_state();
	globalThis.fetch = state.dev ??= create_wrapper(globalThis.fetch);
	state.restarted = true;
}

/**
 * Get the `fetch` that the SSR runtime should wrap, i.e. the one in place after instrumentation.
 * Libraries that only patch `fetch` once per process won't do so again when the server restarts,
 * so the previous `fetch` is reused unless there is a new one.
 */
export function get_base_fetch() {
	const state = get_state();

	if (state.restarted && globalThis.fetch !== state.dev) {
		state.base = globalThis.fetch;
	}

	state.restarted = false;
	return (state.base ??= globalThis.fetch);
}
