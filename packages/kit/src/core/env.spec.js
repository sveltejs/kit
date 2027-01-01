import { expect, test, vi } from 'vitest';
import { create_env_modules } from './env.js';
import { validate_config } from './config/index.js';
import { defineEnvVars } from '../exports/env/index.js';

test('dev client env falls back to validated public values without revalidating them', () => {
	const schema = vi.fn((value) => Number(value));
	const dynamic_schema = vi.fn((value) => new Set(value?.split(',')));
	const variables = defineEnvVars({
		PUBLIC_STATIC: { public: true, static: true, schema },
		PUBLIC_DYNAMIC: { public: true, schema: dynamic_schema },
		PUBLIC_OPTIONAL: { public: true, schema: (value) => value },
		PRIVATE: {}
	});
	const modules = create_env_modules(
		validate_config({ version: { name: 'test' } }),
		variables,
		{ PUBLIC_STATIC: '42', PUBLIC_DYNAMIC: 'a,b', PRIVATE: 'secret' },
		'/generated/env',
		'../../../src/env.js',
		true
	);
	const code = modules['public/client.js'];
	const evaluate = new Function(
		'globalThis',
		`${code.replaceAll('export const ', 'const ')}\nreturn { PUBLIC_STATIC, PUBLIC_DYNAMIC, PUBLIC_OPTIONAL };`
	);

	expect(evaluate({})).toEqual({
		PUBLIC_STATIC: 42,
		PUBLIC_DYNAMIC: new Set(['a', 'b']),
		PUBLIC_OPTIONAL: undefined
	});
	// An actual Kit page may have different, request-specific dynamic values.
	expect(evaluate({ __sveltekit_dev: { env: { PUBLIC_DYNAMIC: 'from page' } } })).toEqual({
		PUBLIC_STATIC: 42,
		PUBLIC_DYNAMIC: 'from page',
		PUBLIC_OPTIONAL: undefined
	});
	expect(schema).toHaveBeenCalledTimes(1);
	expect(dynamic_schema).toHaveBeenCalledTimes(1);
	expect(code).not.toContain('PRIVATE');
	expect(code).not.toContain('secret');
	expect(code).not.toContain('src/env');
});
