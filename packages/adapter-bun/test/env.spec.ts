import process from 'node:process';
import { afterEach, expect, test } from 'bun:test';
import { mock_handoff } from './mocks.js';

mock_handoff();
// the query string avoids an instance that another spec file mocked
const specifier = '../src/env.js?env.spec';
const { env } = (await import(specifier)) as typeof import('../src/env.js');

type Name = Parameters<typeof env>[0];

let changed: Name;

afterEach(() => {
	delete process.env[changed];
});

test.each<[Name, unknown, string[]]>([
	['REUSE_PORT', true, ['1', 'true', 'yes', 'on', 'TRUE']],
	['REUSE_PORT', false, ['0', 'false', 'no', 'off', 'FALSE']],
	['PORT', 0, ['0']],
	['PORT', 65535, ['65535']],
	['BODY_SIZE_LIMIT', 0, ['0']],
	['BODY_SIZE_LIMIT', 512, ['512', '.5K']],
	['BODY_SIZE_LIMIT', 1.5 * 1024 ** 2, ['1.5M']],
	['BODY_SIZE_LIMIT', 2 * 1024 ** 3, ['2g']],
	['BODY_SIZE_LIMIT', Infinity, ['Infinity']]
])('%s is %p for %j', (name, expected, values) => {
	for (const value of values) {
		set_env(name, value);
		expect(env(name)).toBe(expected as any);
	}
});

test.each<[Name, string, string[]]>([
	['REUSE_PORT', 'a boolean', ['enabled', '']],
	['PORT', 'an integer between 0 and 65535', ['', ' ', '65536']],
	['CONNECTION_IDLE_TIMEOUT', 'an integer between 0 and 255', ['256']],
	['SHUTDOWN_TIMEOUT', 'an integer of at least 0', ['']],
	['XFF_DEPTH', 'an integer of at least 1', ['0']],
	[
		'BODY_SIZE_LIMIT',
		'a whole number of bytes with an optional K, M, or G suffix, or Infinity',
		['', '-1', '1B', '1KB', '1T', 'one', '0.1', '9007199254740992']
	]
])('%s has to be %s', (name, expected, values) => {
	for (const value of values) {
		set_env(name, value);
		expect(() => env(name)).toThrow(
			`Invalid value for environment variable ${name}: ${JSON.stringify(value)} (expected ${expected})`
		);
	}
});

function set_env(name: Name, value: string) {
	changed = name;
	process.env[name] = value;
}
