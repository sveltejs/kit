import { expect, test } from 'vitest';
import { is_external_url } from './utils.js';

test('is_external_url checks the base path at a segment boundary', () => {
	expect(is_external_url(new URL('/app', location.href), '/app', false)).toBe(false);
	expect(is_external_url(new URL('/app/a', location.href), '/app', false)).toBe(false);
	expect(is_external_url(new URL('/apple', location.href), '/app', false)).toBe(true);
});

test('is_external_url treats the current page as internal with hash routing', () => {
	// the page itself can be outside `base`
	expect(is_external_url(new URL('#/a', location.href), '/app', true)).toBe(false);
	expect(is_external_url(new URL('/a', location.href), '', true)).toBe(true);
});
