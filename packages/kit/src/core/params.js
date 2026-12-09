/** @import { ParamMatcher } from '@sveltejs/kit/params' */
import * as e from '../messages/build-errors.js';

/**
 * @param {import('types').RouteData[]} routes
 * @returns {Set<string>}
 */
export function collect_matcher_names(routes) {
	/** @type {Set<string>} */
	const names = new Set();

	for (const route of routes) {
		for (const param of route.params) {
			if (param.matcher) names.add(param.matcher);
		}
	}

	return names;
}

/**
 * @param {Record<string, unknown>} params
 * @param {Set<string>} names
 * @param {string} [file]
 */
export function validate_param_matchers(params, names, file) {
	for (const name of names) {
		if (!Object.hasOwn(params, name)) {
			e.param_matcher_missing({ name, file: file || undefined });
		}
	}
}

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
