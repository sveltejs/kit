/** @import { ParamMatcher } from '@sveltejs/kit/params' */
import * as e from '../messages/server-errors.js';
import { collect_matcher_names, validate_param_matchers } from '../utils/params.js';

/**
 * @param {{
 *   routes: import('types').RouteData[];
 *   params_path: string | null;
 *   load: (file: string) => Promise<Record<string, unknown>>;
 * }} opts
 * @returns {Promise<Record<string, ParamMatcher> | null>}
 */
export async function load_and_validate_params({ routes, params_path, load }) {
	const names = collect_matcher_names(routes);

	if (names.size === 0) return null;

	if (!params_path) {
		e.param_matcher_missing({ name: /** @type {string} */ (names.values().next().value) });
	}

	const module = await load(params_path);

	if (!module.params || typeof module.params !== 'object') {
		e.params_export_missing({ file: params_path });
	}

	validate_param_matchers(
		/** @type {Record<string, unknown>} */ (module.params),
		names,
		params_path
	);

	return /** @type {Record<string, ParamMatcher>} */ (module.params);
}
