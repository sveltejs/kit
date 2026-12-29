import { afterEach, expect, test, vi } from 'vitest';
import { env } from './env.js';

vi.mock('#@sveltejs/adapter-node', () => ({ env_prefix: '' }));

afterEach(() => {
	vi.unstubAllEnvs();
});

test.each([
	['PORT', '3000', '3000'],
	['KEEP_ALIVE_TIMEOUT', '0', 0],
	['KEEP_ALIVE_TIMEOUT', '60', 60],
	['KEEP_ALIVE_TIMEOUT', '', undefined],
	['SHUTDOWN_TIMEOUT', '30s', 30],
	['BODY_SIZE_LIMIT', '200', 200],
	['BODY_SIZE_LIMIT', '512K', 512 * 1024],
	['BODY_SIZE_LIMIT', '200m', 200 * 1024 ** 2],
	['BODY_SIZE_LIMIT', '1G', 1024 ** 3],
	['BODY_SIZE_LIMIT', 'Infinity', Infinity]
] as const)('%s=%j is %j', (name, value, expected) => {
	vi.stubEnv(name, value);
	expect(env(name)).toBe(expected);
});

test.each([
	['KEEP_ALIVE_TIMEOUT', '-10', 'an integer of at least 0'],
	['HEADERS_TIMEOUT', 'abc', 'an integer of at least 0'],
	['XFF_DEPTH', '', 'an integer of at least 1'],
	['BODY_SIZE_LIMIT', 'abc', 'a number of bytes with an optional K, M, or G suffix']
] as const)('%s=%j is invalid', (name, value, expected) => {
	vi.stubEnv(name, value);
	expect(() => env(name)).toThrow(
		`Invalid value for environment variable ${name}: "${value}" (expected ${expected})`
	);
});
