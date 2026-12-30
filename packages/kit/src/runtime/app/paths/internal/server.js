// TODO get rid of this module — merge the contents into `../server.js`, and expose it to the
// rest of the codebase as `#app/paths/server`, with an export condition that errors if
// it is imported on the client

export const base = __SVELTEKIT_PATHS_BASE__;
export let assets = __SVELTEKIT_PATHS_ASSETS__ || base;
export const app_dir = __SVELTEKIT_APP_DIR__;
export const relative = __SVELTEKIT_PATHS_RELATIVE__;

/**
 * The relative path from a document at `pathname` to the base path
 * @param {string} pathname
 */
export function get_relative_base(pathname) {
	const segments = pathname.slice(base.length).split('/').slice(2);
	return segments.map(() => '..').join('/') || '.';
}

/** @param {string} path */
export function set_assets(path) {
	assets = path;
}
