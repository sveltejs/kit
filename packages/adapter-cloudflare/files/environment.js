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
 * The environment variables SvelteKit can read. Bindings such as a Secrets Store secret are left
 * out because they are only declared in the Wrangler configuration, so they don't exist in
 * `process.env` during development, and they are used through `cloudflare:workers` instead
 * @type {Record<string, any>}
 */
const variables = {};

for (const [key, value] of Object.entries(env)) {
	if (is_variable(value)) variables[key] = value;
}

export default variables;
