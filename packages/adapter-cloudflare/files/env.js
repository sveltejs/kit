import { env } from 'cloudflare:workers';

/**
 * Variables and secrets are strings or JSON values, anything else is a binding to a resource
 * @param {unknown} value
 * @returns {boolean}
 */
function is_variable(value) {
	if (value === null || typeof value !== 'object') return typeof value !== 'function';

	const prototype = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === Array.prototype;
}

/**
 * The environment variables SvelteKit can read
 * @type {Record<string, any>}
 */
export const environment_variables = {};

for (const [key, value] of Object.entries(env)) {
	if (is_variable(value)) environment_variables[key] = value;
}
