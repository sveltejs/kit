import process from 'node:process';
import { afterEach, expect, test } from 'bun:test';
import { mock_handoff } from './mocks.js';

type Name = Parameters<typeof import('../src/env.js').env>[0];

const changed = new Set<string>();
let instance = 0;

afterEach(() => {
	for (const name of changed) delete process.env[name];
	changed.clear();
});

test('reads the prefixed variable, and an absent one is undefined', async () => {
	set_env('APP_PORT', '4000');
	set_env('HOST', 'localhost');
	const { env } = await load_env('APP_');

	expect(env('PORT')).toBe(4000);
	expect(env('HOST')).toBeUndefined();
});

test('rejects unexpected variables that use a configured prefix', async () => {
	set_env('UNIQUE_ADAPTER_OPTION', 'value');

	await expect(load_env('UNIQUE_ADAPTER_')).rejects.toThrow(
		'unexpectedly saw UNIQUE_ADAPTER_OPTION'
	);
});

const valid: Partial<Record<Name, Record<string, string | number | boolean>>> = {
	// an explicitly empty value is present
	HOST: { '': '' },
	ADDRESS_HEADER: { 'X-Forwarded-For': 'x-forwarded-for' },
	REUSE_PORT: { '1': true, true: true, TRUE: true, yes: true, YES: true, on: true, ON: true },
	IPV6_ONLY: {
		'0': false,
		false: false,
		FALSE: false,
		no: false,
		NO: false,
		off: false,
		OFF: false
	},
	PORT: { '0': 0, '65535': 65535 },
	SHUTDOWN_TIMEOUT: { '0': 0, '42': 42, '9007199254740991': Number.MAX_SAFE_INTEGER },
	BODY_SIZE_LIMIT: {
		'0': 0,
		'512': 512,
		'.5K': 512,
		'512K': 512 * 1024,
		'1.5M': 1.5 * 1024 * 1024,
		'2g': 2 * 1024 * 1024 * 1024,
		Infinity: Infinity
	},
	ORIGIN: {
		'http://localhost:3000': 'http://localhost:3000',
		' https://example.com:443 ': 'https://example.com',
		'https://example.com/path?query=1#hash': 'https://example.com'
	}
};

const syntax = 'a non-negative number with an optional K, M, or G suffix, or Infinity';
const url = "an http:// or https:// URL, e.g. 'https://my.site'";

const invalid: Partial<Record<Name, Record<string, string[]>>> = {
	REUSE_PORT: { 'a boolean': ['enabled', ''] },
	SHUTDOWN_TIMEOUT: {
		'a non-negative integer': ['-1', '+1', '1.5', '1e2', ' 1', ''],
		'an integer at least 0': ['9007199254740992']
	},
	PORT: { 'a non-negative integer': [''], 'an integer between 0 and 65535': ['65536'] },
	XFF_DEPTH: { 'an integer at least 1': ['0'] },
	CONNECTION_IDLE_TIMEOUT: { 'an integer between 0 and 255': ['256'] },
	BODY_SIZE_LIMIT: {
		[syntax]: ['', '-1', '1B', '1KB', '1T', 'one'],
		'a non-negative number of whole bytes': ['0.1', '9007199254740992']
	},
	ORIGIN: { [url]: ['', 'example.com', 'ftp://example.com'] }
};

for (const [name, cases] of Object.entries(valid) as Array<
	[Name, Record<string, string | number | boolean>]
>) {
	test.each(Object.entries(cases))(`${name}=%j is %p`, async (value, expected) => {
		set_env(name, value);
		const { env } = await load_env();

		expect(env(name)).toBe(expected);
	});
}

for (const [name, cases] of Object.entries(invalid) as Array<[Name, Record<string, string[]>]>) {
	for (const [expected, values] of Object.entries(cases)) {
		test.each(values)(`${name}=%j is not ${expected}`, async (value) => {
			set_env(name, value);
			const { env } = await load_env();

			expect(() => env(name)).toThrow(
				`Invalid value for environment variable ${name}: ${JSON.stringify(value)} (expected ${expected})`
			);
		});
	}
}

async function load_env(prefix = '') {
	mock_handoff({ env_prefix: prefix });
	// a fresh query string re-runs the module-level prefix check
	const specifier = `../src/env.js?instance=${++instance}`;
	return (await import(specifier)) as typeof import('../src/env.js');
}

function set_env(name: string, value: string) {
	changed.add(name);
	process.env[name] = value;
}
