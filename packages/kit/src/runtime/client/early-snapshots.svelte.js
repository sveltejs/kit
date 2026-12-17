import { untrack } from 'svelte';

/**
 * @typedef {{ index: number; reset_registrations: Set<import('./snapshots.js').SnapshotRegistration> }} Restoring
 */

/**
 * The navigation whose page is being put in place, from the moment its update is applied until
 * it finishes, so that `early` snapshots restore in the same flush as the update.
 * @type {Restoring | null}
 */
let restoring = $state.raw(null);

/** @param {Restoring} navigation */
export function start_restoring(navigation) {
	restoring = navigation;
}

/** @param {Restoring | null} navigation */
export function stop_restoring(navigation) {
	if (restoring === navigation) restoring = null;
}

/**
 * Restores an `early` snapshot as soon as a navigation's update is applied: components that stay
 * restore in the flush that updates the page, components it mounts when they mount. Either way
 * this happens after the DOM is updated and before deferred transitions measure it.
 * @param {(navigation: Restoring) => void} restore
 */
export function restore_early(restore) {
	$effect(() => {
		const navigation = restoring;
		if (navigation) untrack(() => restore(navigation));
	});
}
