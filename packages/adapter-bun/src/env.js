/** @import { Parser } from '@sveltejs/adapter-server/runtime' */
import process from 'node:process';
import { createEnv, header, integer, origin } from '@sveltejs/adapter-server/runtime';
import { env_prefix } from '#@sveltejs/adapter-bun';

/** @type {Parser<boolean>} */
const boolean = (value, fail) => {
	if (/^(1|true|yes|on)$/i.test(value)) return true;
	if (/^(0|false|no|off)$/i.test(value)) return false;
	return fail('a boolean');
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

export const env = createEnv(process.env, env_prefix, {
	SOCKET_PATH: String,
	HOST: String,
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
});
