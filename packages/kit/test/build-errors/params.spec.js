import { expect, test } from 'vitest';
import { build, timeout } from './utils.js';

test('a route using a matcher that the params file does not define fails the build', { timeout }, () => {
	const output = build('param-matcher-missing');

	expect(output).toContain('param_matcher_missing');
	expect(output).toContain('No matcher found for parameter `missing` in `src/params.ts`');
});
