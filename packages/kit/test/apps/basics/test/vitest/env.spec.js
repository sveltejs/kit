import { expect, test } from 'vitest';

// These projects run without a Kit-rendered page or test setup globals.
test('public env vars are available outside a Kit page', async () => {
	const env = await import('$app/env/public');
	expect(env.PUBLIC_STATIC).toBe('accessible anywhere/replaced at build time');
	expect(env.PUBLIC_DYNAMIC).toBe('accessible anywhere/evaluated at run time');
	expect(env.PUBLIC_THEME).toBe('groovy');
	expect(Object.keys(env).every((name) => name.startsWith('PUBLIC_'))).toBe(true);
});

test('app version is available outside a Kit page', async () => {
	const { browser, version } = await import('$app/env');
	expect(browser).toBe(typeof window !== 'undefined');
	expect(version).toBe('TEST_VERSION');
});
