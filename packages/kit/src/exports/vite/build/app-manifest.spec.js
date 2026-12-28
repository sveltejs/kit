import { expect, test } from 'vitest';
import { replace_manifest_globals } from './app-manifest.js';

const code =
	'export default [globalThis.__sveltekit_manifest_immutable__, globalThis.__sveltekit_manifest_prerendered__]';

/** @param {string} code */
const evaluate = (code) => (0, eval)(code.replace('export default', ''));

test.each([
	'</script><script>alert(1)</script>',
	'<!--<script>',
	`"'\\$&\u2028`,
	'globalThis.__sveltekit_manifest_immutable__',
	'globalThis.__sveltekit_manifest_prerendered__'
])('safely inserts %s', (path) => {
	const values = { immutable: [{ path: 'a.js' }], prerendered: [{ path }] };
	const replaced = replace_manifest_globals(code, values);

	expect(evaluate(replaced)).toEqual([values.immutable, values.prerendered]);
	expect(replaced).not.toContain('<');
	expect(replace_manifest_globals(replaced, values)).toBe(replaced);
});
