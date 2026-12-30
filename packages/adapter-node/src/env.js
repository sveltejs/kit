/** @import { Parser } from '@sveltejs/adapter-server/runtime' */
import process from 'node:process';
import { createEnv, integer, origin } from '@sveltejs/adapter-server/runtime';
import { env_prefix } from '#@sveltejs/adapter-node';

/** @type {Parser<number>} */
const number = (value) => parseInt(value);

/** @type {Parser<number | undefined>} */
const timeout = (value, fail) => (value ? integer(0)(value, fail) : undefined);

/** @type {Parser<number>} */
const bytes = (value, fail) => {
	const exponent = ['K', 'M', 'G'].indexOf(value.slice(-1).toUpperCase()) + 1;
	const parsed = Number(exponent ? value.slice(0, -1) : value) * 1024 ** exponent;
	return isNaN(parsed) ? fail('a number of bytes with an optional K, M, or G suffix') : parsed;
};

export const env = createEnv(process.env, env_prefix, {
	SOCKET_PATH: String,
	HOST: String,
	PORT: String,
	ORIGIN: origin,
	XFF_DEPTH: integer(1),
	ADDRESS_HEADER: String,
	PROTOCOL_HEADER: String,
	HOST_HEADER: String,
	PORT_HEADER: String,
	BODY_SIZE_LIMIT: bytes,
	SHUTDOWN_TIMEOUT: number,
	IDLE_TIMEOUT: number,
	KEEP_ALIVE_TIMEOUT: timeout,
	HEADERS_TIMEOUT: timeout
});
