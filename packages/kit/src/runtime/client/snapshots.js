import { DEV } from 'esm-env';
import { onMount } from 'svelte';
import * as storage from './session-storage.js';
import { NAVIGATION_SNAPSHOT_KEY } from './constants.js';
import { hash } from '../../utils/hash.js';
import { parse, stringify } from '#app/internal/transport';
import * as e from '../../messages/client-errors.js';
import { create_snapshot_value, on_teardown } from './snapshot-value.svelte.js';

/**
 * @typedef {{ id: string; capture: () => any; restore?: (value: any) => void; reset?: true | (() => void); mounted: boolean; has_value: boolean; set: (serialized: string | undefined) => void }} SnapshotRegistration
 */

// Function snapshots use history indexes so shallow entries have distinct state.
/** @type {Record<string, Record<string, string>>} */
const navigation_snapshots = storage.get(NAVIGATION_SNAPSHOT_KEY) ?? {};

/** @type {Set<SnapshotRegistration>} */
const snapshot_registrations = new Set();

/**
 * Every snapshot of a component that exists, whether or not it has mounted yet.
 * @type {Set<SnapshotRegistration>}
 */
const snapshot_values = new Set();

/**
 * The history entry whose values components see. It changes together with the page, unlike
 * the router's own index. `null` until the app has hydrated: the server didn't have the values.
 * @type {number | null}
 */
let entered_index = null;

/**
 * Makes the values saved for a history entry available as `snapshot(...).current`. Call it right
 * before the page is updated, so that components see them from the start.
 *
 * A component that stays keeps what it has if the entry has no value for it. Otherwise opening a
 * modal with `pushState` would clear the form behind it. `reset` opts out of that.
 * @param {number} index
 */
export function enter_navigation_snapshot(index) {
	entered_index = index;
	const values = navigation_snapshots[index];

	for (const registration of snapshot_values) {
		const has_value = values !== undefined && Object.hasOwn(values, registration.id);

		if (has_value) {
			registration.set(values[registration.id]);
		} else if (registration.mounted ? registration.reset : registration.has_value) {
			registration.set(undefined);
		} else {
			continue;
		}

		// until it mounts, remember that it had a value: it may have used it already
		registration.has_value = has_value || (!registration.mounted && registration.has_value);
	}
}

/**
 * Whether a component that hasn't mounted yet, such as one in a fork, has ever got a saved value.
 * @returns {boolean}
 */
export function has_unmounted_value() {
	for (const registration of snapshot_values) {
		if (!registration.mounted && registration.has_value) return true;
	}

	return false;
}

/**
 * Runs `fn`, which creates components for an entry that doesn't exist yet. Without this they
 * would see the values of the current one.
 * @template T
 * @param {() => T} fn
 * @returns {T}
 */
export function without_snapshot_values(fn) {
	const index = entered_index;
	entered_index = null;

	try {
		return fn();
	} finally {
		entered_index = index;
	}
}

/**
 * The registrations mounted right now. Take before navigating and pass to
 * `restore_navigation_snapshot` — only these are eligible for `reset`.
 * @returns {Set<SnapshotRegistration>}
 */
export function current_registrations() {
	return new Set(snapshot_registrations);
}

// injected by client.js: the live history index while the router is idle, null mid-navigation
/** @type {() => number | null} */
let get_idle_history_index = () => null;

/** @param {() => number | null} fn */
export function init_snapshots(fn) {
	get_idle_history_index = fn;
}

/** @param {number} index */
export function capture_navigation_snapshot(index) {
	if (snapshot_registrations.size === 0) {
		delete navigation_snapshots[index];
		return;
	}

	navigation_snapshots[index] = Object.fromEntries(
		Array.from(snapshot_registrations, ({ id, capture }) => [id, stringify(capture())])
	);
}

/**
 * @param {number} index
 * @param {Set<SnapshotRegistration>} [reset_registrations]
 */
export function restore_navigation_snapshot(index, reset_registrations) {
	const values = navigation_snapshots[index];

	for (const registration of snapshot_registrations) {
		if (values && Object.hasOwn(values, registration.id)) {
			registration.restore?.(parse(values[registration.id]));
		} else if (reset_registrations?.has(registration) && typeof registration.reset === 'function') {
			registration.reset();
		}
	}
}

/** @param {number} index */
export function has_navigation_snapshot(index) {
	return Object.hasOwn(navigation_snapshots, index);
}

/** @param {number} index */
export function delete_navigation_snapshot(index) {
	delete navigation_snapshots[index];
}

/** @param {number} index */
export function persist_navigation_snapshots(index) {
	capture_navigation_snapshot(index);
	storage.set(NAVIGATION_SNAPSHOT_KEY, navigation_snapshots);
}

/**
 * @param {string | undefined} stack
 * @returns {string}
 */
function callsite_id(stack) {
	let frames = stack?.split('\n') ?? [];
	if (frames[0]?.trim() === 'Error') frames = frames.slice(1);

	// only the callsite frame is stable: frames above it differ between hydration and
	// re-mounting, and Vite query strings (stripped here) change on module invalidation
	const frame = frames[1]?.replace(/\?[^)\s]*(?=:\d+:\d+\)?$)/, '');

	if (!frame) {
		e.snapshot_id_missing();
	}

	return hash(frame);
}

/**
 * A lifecycle function that captures state before navigating and restores it when traversing history.
 *
 * By default, the snapshot `id` is generated from the call site. Pass an explicit `id` to keep snapshots stable across deployments or distinguish multiple uses of a shared helper.
 *
 * The captured value is returned as `current`. It is available from the start when the component is created by going back or forward, before anything renders, and it updates together with the page if the component stays. It is `undefined` if there is nothing to restore, and while the page hydrates. The optional `restore` callback gets the same value, after `afterNavigate` callbacks.
 *
 * A component that stays during a navigation keeps its state if there is no captured value to restore, such as when a new history entry is created. Pass `reset: true` to make `current` `undefined` then, or a callback to be called. Captured values are serialized with the app's transport hook.
 *
 * `snapshot` must be called during a component initialization. It remains active as long as the component is mounted.
 * @template T
 * @param {{ id?: string; capture: () => T; restore?: (value: T) => void; reset?: true | (() => void) }} options
 * @returns {{ readonly current: T | undefined }}
 */
export function snapshot(options) {
	let id = options.id;
	if (id === undefined) {
		// restore any lowered third-party limit, else every callsite collapses to one id
		const limit = Error.stackTraceLimit;
		const lowered = typeof limit === 'number' && limit < 3;
		if (lowered) Error.stackTraceLimit = 3;
		const stack = new Error().stack;
		if (lowered) Error.stackTraceLimit = limit;

		id = callsite_id(stack);
	}

	const serialized = entered_index === null ? undefined : navigation_snapshots[entered_index]?.[id];
	const { value, set } = create_snapshot_value(serialized);

	/** @type {SnapshotRegistration} */
	const registration = {
		...options,
		id,
		mounted: false,
		has_value: serialized !== undefined,
		set
	};

	snapshot_values.add(registration);
	on_teardown(() => snapshot_values.delete(registration));

	onMount(() => {
		registration.mounted = true;

		if (DEV && Array.from(snapshot_registrations).some((existing) => existing.id === id)) {
			e.snapshot_duplicate_id(options.id === undefined ? undefined : { id: options.id });
		}

		const index = get_idle_history_index();
		if (index !== null) {
			const values = navigation_snapshots[index];
			if (values && Object.hasOwn(values, id)) {
				registration.restore?.(parse(values[id]));
			}
		}

		snapshot_registrations.add(registration);

		return () => {
			snapshot_registrations.delete(registration);
		};
	});

	return value;
}
