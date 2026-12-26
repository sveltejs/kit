import { exec } from 'node:child_process';
import * as fs from 'node:fs';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { assert, expect, test } from 'vitest';
import { replace_hydration_attrs } from '../../test-utils';

const build = fileURLToPath(new URL('../build', import.meta.url));

/** @param {string} file */
const read = (file) => fs.readFileSync(`${build}/${file}`, 'utf-8');

test('prerenders /path-base', () => {
	const content = replace_hydration_attrs(read('index.html'));
	expect(content).toMatch('<h1>hello</h1>');
});

test('prerenders nested /path-base', () => {
	const content = replace_hydration_attrs(read('nested/index.html'));
	expect(content).toMatch('<h1>nested hello</h1>');
});

test('adds CSP headers via meta tag', () => {
	const content = read('index.html');
	expect(content).toMatch(
		'<meta http-equiv="content-security-policy" content="script-src \'self\' \'sha256-'
	);
});

test('does not copy `public` into `_app`', () => {
	assert.isFalse(fs.existsSync(`${build}/_app/robots.txt`));
});

// https://github.com/sveltejs/kit/issues/4340
test('populates fallback 200.html file', () => {
	const content = read('200.html');
	assert.isNotEmpty(content);
});

test('respects --mode when prerendering', () => {
	const content = replace_hydration_attrs(read('mode/custom/index.html'));
	expect(content).toMatch('<h1>custom</h1>');
});

test('does not prerender linked +server.js route', () => {
	assert.isFalse(fs.existsSync(`${build}/rss.xml`));
});

// https://github.com/sveltejs/kit/issues/10735
// A non-prerendered page that has a POST-only +server.js sibling must not cause the
// crawler to fail (previously the endpoint was preferred over the page during prerendering,
// resulting in a 405). The build succeeding (and the route not being written) verifies the fix.
test('does not fail when crawling a non-prerendered page with a POST-only +server.js sibling', () => {
	assert.isFalse(fs.existsSync(`${build}/non-prerendered-page-and-endpoint.html`));
	assert.isFalse(fs.existsSync(`${build}/non-prerendered-page-and-endpoint/index.html`));
});

test('adds CSP hashes for hydratable scripts via meta tag', () => {
	const content = read('csp-hydratable/index.html');

	// Verify the page rendered correctly
	expect(replace_hydration_attrs(content)).toMatch(
		'<h1 id="hydratable-result">prerendered-value</h1>'
	);

	// This hash could change if Svelte changes how it generates hydratable script elements, but the alternative
	// (trying to extract the script block and hash it to compare) is more annoying than maybe at some point in the future
	// having to update this
	expect(content).toMatch(
		/<meta http-equiv="content-security-policy" content=".*'sha256-xWnzKGZbZBWKfvJVEFtrpB\/s9zyyMDyQZt49JX2PAJQ='.*"/
	);
});

test('renames immutable files when their `$app/manifest` data changes', async () => {
	const cwd = fileURLToPath(new URL('..', import.meta.url));

	/**
	 * Builds the app, and returns the contents of its immutable JavaScript files
	 * @param {string} name
	 * @param {{ asset: string, mode: string }} options `mode` determines which page is prerendered
	 */
	async function build(name, { asset, mode }) {
		const dir = `.svelte-kit/manifest-${name}`;
		fs.rmSync(`${cwd}/${dir}`, { recursive: true, force: true });
		fs.mkdirSync(`${cwd}/${dir}/assets`, { recursive: true });
		fs.writeFileSync(`${cwd}/${dir}/assets/${asset}`, '');

		await promisify(exec)(`pnpm vite build --mode ${mode}`, {
			cwd,
			env: { ...process.env, ASSETS: `${dir}/assets`, OUT_DIR: `${dir}/out` }
		});

		const immutable = `${cwd}/${dir}/out/output/client/_app/immutable`;
		const files = fs.readdirSync(immutable, { recursive: true, encoding: 'utf-8' });
		return new Map(
			files
				.filter((file) => file.endsWith('.js'))
				.map((file) => [file, fs.readFileSync(`${immutable}/${file}`, 'utf-8')])
		);
	}

	const [original, other_page, other_asset] = await Promise.all([
		build('original', { asset: 'one.txt', mode: 'alpha' }),
		build('other-page', { asset: 'one.txt', mode: 'beta' }),
		build('other-asset', { asset: 'two.txt', mode: 'alpha' })
	]);

	/**
	 * @param {Map<string, string>} files
	 * @param {string} content
	 */
	const find = (files, content) => [...files].filter(([, code]) => code.includes(content));

	expect(find(original, 'mode/alpha')).toHaveLength(1);
	expect(find(other_page, 'mode/beta')).toHaveLength(1);
	expect(find(other_asset, 'two.txt')).toHaveLength(1);

	for (const files of [other_page, other_asset]) {
		for (const [file, code] of original) {
			if (files.has(file)) expect(files.get(file), file).toBe(code);
		}
	}

	// nothing in the browser uses `immutable`, so it shouldn't be downloaded
	expect(find(original, '"_app/immutable/')).toHaveLength(0);
}, 60_000);
