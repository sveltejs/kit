import { platform } from 'node:os';
import { expect, test } from 'vitest';
import { dev } from '$app/env';

test('runs ordinary Node tests with the Cloudflare adapter configured', () => {
	expect(dev).toBe(true);
	expect(platform()).toBeTypeOf('string');
});
