import process from 'node:process';
import { env_prefix } from '#@sveltejs/adapter-bun';

/**
 * Turns the text of a variable into its value, or calls `fail` with what the text should have been
 * @template T
 * @typedef {(value: string, fail: (expected: string) => never) => T} Parser
 */

/** @type {Parser<boolean>} */
const boolean = (value, fail) => {
	const [, on] = /^(?:(1|true|yes|on)|0|false|no|off)$/i.exec(value) ?? fail('a boolean');
	return on !== undefined;
};

/** @type {(min?: number, max?: number) => Parser<number>} */
const integer =
	(min = 0, max = Infinity) =>
	(value, fail) => {
		if (!/^\d+$/.test(value)) fail('a non-negative integer');

		const number = Number(value);
		return Number.isSafeInteger(number) && number >= min && number <= max
			? number
			: fail(`an integer ${max === Infinity ? `at least ${min}` : `between ${min} and ${max}`}`);
	};

/** @type {Parser<number>} */
const bytes = (value, fail) => {
	// adapter-node documents Infinity as the value that disables the limit
	if (value === 'Infinity') return Infinity;

	const [, amount, unit = 'B'] =
		/^(\d+(?:\.\d*)?|\.\d+)([KMG])?$/i.exec(value) ??
		fail('a non-negative number with an optional K, M, or G suffix, or Infinity');
	const number = Number(amount) * 1024 ** 'BKMG'.indexOf(unit.toUpperCase());

	return Number.isSafeInteger(number) ? number : fail('a non-negative number of whole bytes');
};

/**
 * Ignores any path, query or hash (e.g. `https://my.site/app` becomes `https://my.site`)
 * @type {Parser<string>}
 */
const origin = (value, fail) => {
	const url = URL.parse(value.trim());
	return url && /^https?:$/.test(url.protocol)
		? url.origin
		: fail("an http:// or https:// URL, e.g. 'https://my.site'");
};

/** @type {Parser<string>} */
const header = (value) => value.toLowerCase();

const variables = {
	SOCKET_PATH: String,
	HOST: String,
	PORT: integer(0, 65535),
	ORIGIN: origin,
	REUSE_PORT: boolean,
	IPV6_ONLY: boolean,
	CONNECTION_IDLE_TIMEOUT: integer(0, 255),
	BODY_SIZE_LIMIT: bytes,
	SHUTDOWN_TIMEOUT: integer(),
	DEVELOPMENT: boolean,
	XFF_DEPTH: integer(1),
	ADDRESS_HEADER: header,
	PROTOCOL_HEADER: header,
	HOST_HEADER: header,
	PORT_HEADER: header
};

/** @typedef {{ [K in keyof typeof variables]: ReturnType<(typeof variables)[K]> }} Values */

if (env_prefix) {
	for (const name in process.env) {
		if (name.startsWith(env_prefix) && !Object.hasOwn(variables, name.slice(env_prefix.length))) {
			throw new Error(
				`You should change envPrefix (${env_prefix}) to avoid conflicts with existing environment variables — unexpectedly saw ${name}`
			);
		}
	}
}

/**
 * The parsed value of an environment variable, or `undefined` if it is not set
 * @template {keyof Values} K
 * @param {K} name
 * @returns {Values[K] | undefined}
 */
export function env(name) {
	const value = process.env[env_prefix + name];
	if (value === undefined) return;

	// indexing this type with `K` gives `Parser<Values[K]>`, where `variables[name]` is a union of every parser
	/** @type {{ [K in keyof Values]: Parser<Values[K]> }} */
	const parsers = variables;

	return parsers[name](value, (expected) => {
		throw new Error(
			`Invalid value for environment variable ${env_prefix + name}: ${JSON.stringify(value)} (expected ${expected})`
		);
	});
}
