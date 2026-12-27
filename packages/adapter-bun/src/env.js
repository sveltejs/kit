import process from 'node:process';
import { env_prefix } from '#@sveltejs/adapter-bun';

/**
 * Parses the text of a variable, or calls `fail` with a description of what it should have been
 * @template T
 * @typedef {(value: string, fail: (expected: string) => never) => T} Parser
 */

/** @type {Parser<string>} */
const string = (value) => value;

/** @type {Parser<string>} */
const header = (value) => value.toLowerCase();

/** @type {Parser<boolean>} */
const boolean = (value, fail) => {
	if (/^(1|true|yes|on)$/i.test(value)) return true;
	if (/^(0|false|no|off)$/i.test(value)) return false;
	return fail('a boolean');
};

/** @type {(min: number, max?: number) => Parser<number>} */
const integer =
	(min, max = Infinity) =>
	(value, fail) => {
		const number = /^\d+$/.test(value) ? Number(value) : NaN;
		if (Number.isSafeInteger(number) && number >= min && number <= max) return number;
		return fail(
			`an integer ${max === Infinity ? `of at least ${min}` : `between ${min} and ${max}`}`
		);
	};

/** @type {Parser<number>} */
const bytes = (value, fail) => {
	// adapter-node documents Infinity as the value that disables the limit
	if (value === 'Infinity') return Infinity;

	const [, amount, unit] = /^(\d+(?:\.\d*)?|\.\d+)([KMG]?)$/i.exec(value) ?? [];
	const number = Number(amount) * 1024 ** ['', 'K', 'M', 'G'].indexOf(unit?.toUpperCase());
	if (Number.isSafeInteger(number)) return number;
	return fail('a whole number of bytes with an optional K, M, or G suffix, or Infinity');
};

/**
 * Ignores any path, query or hash (e.g. `https://my.site/app` becomes `https://my.site`)
 * @type {Parser<string>}
 */
const origin = (value, fail) => {
	const url = URL.parse(value.trim());
	if (url?.protocol === 'http:' || url?.protocol === 'https:') return url.origin;
	return fail("an http:// or https:// URL, e.g. 'https://my.site'");
};

const variables = {
	SOCKET_PATH: string,
	HOST: string,
	PORT: integer(0, 65535),
	ORIGIN: origin,
	REUSE_PORT: boolean,
	IPV6_ONLY: boolean,
	CONNECTION_IDLE_TIMEOUT: integer(0, 255),
	BODY_SIZE_LIMIT: bytes,
	SHUTDOWN_TIMEOUT: integer(0),
	DEVELOPMENT: boolean,
	XFF_DEPTH: integer(1),
	ADDRESS_HEADER: header,
	PROTOCOL_HEADER: header,
	HOST_HEADER: header,
	PORT_HEADER: header
};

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
 * @template {keyof typeof variables} K
 * @param {K} name
 * @returns {ReturnType<(typeof variables)[K]> | undefined}
 */
export function env(name) {
	const value = process.env[env_prefix + name];
	if (value === undefined) return;

	const parsed = variables[name](value, (expected) => {
		throw new Error(
			`Invalid value for environment variable ${env_prefix + name}: ${JSON.stringify(value)} (expected ${expected})`
		);
	});
	return /** @type {ReturnType<(typeof variables)[K]>} */ (parsed);
}
