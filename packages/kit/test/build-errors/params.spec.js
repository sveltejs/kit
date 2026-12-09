import { expect, test } from 'vitest';
import { build, timeout } from './utils.js';

test('a matcher missing from the compiled params file fails the build', { timeout }, () => {
	expect(build('param-matcher-missing')).toContainKitDiagnostic('param_matcher_missing', {
		contains: ['No matcher found for parameter `missing` in `src/params.ts`']
	});
});
