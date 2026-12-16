import * as e from '../messages/server-errors.js';

/**
 * @param {Array<Pick<import('types').RouteData, 'params'>>} routes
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
