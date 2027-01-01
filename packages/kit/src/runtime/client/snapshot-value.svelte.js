import { parse } from '#app/internal/transport';

/**
 * What `snapshot` returns, and the function that changes it.
 * @param {string | undefined} serialized
 */
export function create_snapshot_value(serialized) {
	// A new function for every restore. A value that equals the previous one still has to
	// count as a change, because the component may have moved on from it in the meantime.
	let read = $state.raw(deserialize(serialized));

	return {
		value: {
			get current() {
				return read();
			}
		},
		/** @param {string | undefined} serialized */
		set(serialized) {
			read = deserialize(serialized);
		}
	};
}

/**
 * Parses only if somebody reads it, and only once.
 * @param {string | undefined} serialized
 * @returns {() => any}
 */
function deserialize(serialized) {
	if (serialized === undefined) return () => undefined;

	/** @type {{ value: any } | undefined} */
	let parsed;
	return () => (parsed ??= { value: parse(serialized) }).value;
}

/**
 * Runs `fn` when the current component is destroyed, also if it never mounted.
 * @param {() => void} fn
 */
export function on_teardown(fn) {
	$effect.pre(() => fn);
}
