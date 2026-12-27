/** @import { Parser } from '@sveltejs/adapter-server/runtime' */
import process from 'node:process';
import { createEnv, header, integer, origin } from '@sveltejs/adapter-server/runtime';
import { env_prefix } from '#@sveltejs/adapter-node';
import { parse_as_bytes } from './utils.js';

/** @type {Parser<number>} */
const number = (value) => parseInt(value);

/** @type {Parser<number | undefined>} */
const timeout = (value, fail) => (value ? integer(0)(value, fail) : undefined);

/** @type {Parser<number>} */
const bytes = (value, fail) => {
	const parsed = parse_as_bytes(value);
	return isNaN(parsed) ? fail('a number of bytes with an optional K, M, or G suffix') : parsed;
};

export const env = createEnv(process.env, env_prefix, {
	SOCKET_PATH: String,
	HOST: String,
	PORT: String,
	ORIGIN: origin,
	XFF_DEPTH: number,
	ADDRESS_HEADER: header,
	PROTOCOL_HEADER: header,
	HOST_HEADER: header,
	PORT_HEADER: header,
	BODY_SIZE_LIMIT: bytes,
	SHUTDOWN_TIMEOUT: number,
	IDLE_TIMEOUT: number,
	KEEP_ALIVE_TIMEOUT: timeout,
	HEADERS_TIMEOUT: timeout
});
