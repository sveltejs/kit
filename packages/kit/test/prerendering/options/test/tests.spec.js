import { exec, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { parseSync } from 'vite';
import { assert, describe, expect, test, vi } from 'vitest';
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

describe('`$app/manifest` data in immutable files', () => {
	const cwd = fileURLToPath(new URL('..', import.meta.url));

	/**
	 * Builds an app with a page and a worker that only use one export of `$app/manifest`, and
	 * returns the contents of its immutable JavaScript files
	 * @param {string} used
	 * @param {{ asset?: string, page?: string, route?: string, strategy?: string, minify?: boolean }} [options]
	 */
	async function build(
		used,
		{ asset = 'one', page = 'one', route = 'one', strategy = 'split', minify = false } = {}
	) {
		// always the same directory, because the output includes paths
		const dir = `.svelte-kit/manifest-${used}-${strategy}`;

		/** @type {Record<string, string>} */
		const app = {
			// linked from `src/app.html`
			'assets/favicon.png': '',
			[`assets/${asset}.txt`]: '',
			[`routes/${route}/+server.js`]: 'export const GET = () => new Response();',
			// building this must not undo changes to other files
			'service-worker.js': `self.addEventListener('install', () => {});`,
			'worker.js': `import { ${used} } from '$app/manifest'; postMessage(${used});`,
			'inline-worker.js': `import { prerendered } from '$app/manifest'; postMessage(prerendered);`,
			'routes/+page.svelte': `<script>
				import { ${used} } from '$app/manifest';
				import InlineWorker from '../inline-worker.js?worker&inline';
				const start = () => new Worker(new URL('../worker.js', import.meta.url), { type: 'module' });
			</script>
			<button onclick={start}>{JSON.stringify(${used})}</button>
			<button onclick={() => new InlineWorker()}>inline</button>`,
			// `prerendered` is an empty array while prerendering
			'routes/mode/[mode]/+page.server.js': `
				import { prerendered } from '$app/manifest';
				export const prerender = true;
				export const load = () => ({ paths: prerendered.map((page) => page.path) });
			`,
			'routes/mode/[mode]/+page.svelte': ''
		};

		fs.rmSync(`${cwd}/${dir}`, { recursive: true, force: true });
		for (const [file, content] of Object.entries(app)) {
			fs.mkdirSync(path.dirname(`${cwd}/${dir}/${file}`), { recursive: true });
			fs.writeFileSync(`${cwd}/${dir}/${file}`, content);
		}

		await promisify(exec)(`pnpm vite build --mode ${page}`, {
			cwd,
			env: { ...process.env, APP_DIR: dir, BUNDLE_STRATEGY: strategy, MINIFY: minify ? 'true' : '' }
		});

		return read_immutable(dir);
	}

	/** @param {string} dir */
	function read_immutable(dir) {
		const immutable = `${cwd}/${dir}/out/output/client/_app/immutable`;
		return Object.fromEntries(
			fs
				.readdirSync(immutable, { recursive: true, encoding: 'utf-8' })
				.filter((file) => file.endsWith('.js'))
				.map((file) => [file, fs.readFileSync(`${immutable}/${file}`, 'utf-8')])
		);
	}

	test.concurrent.each([
		// minifying can change the quotes around inline workers
		{
			used: 'assets',
			content: 'one.txt',
			change: { asset: 'two' },
			unrelated: { page: 'two' },
			minify: true
		},
		{ used: 'routes', content: '"/one"', change: { route: 'two' }, unrelated: { asset: 'two' } },
		{ used: 'prerendered', content: 'mode/one', change: { page: 'two' } }
	])(
		'renames files that use `$used` when it changes',
		{ timeout: 60_000 },
		async ({ used, content, change, unrelated, minify }) => {
			const before = await build(used, { minify });
			const after = await build(used, { ...change, minify });

			// the page and the worker
			expect(Object.values(before).filter((code) => code.includes(content))).toHaveLength(2);
			expect(Object.values(after).join()).not.toContain(content);

			for (const [file, code] of Object.entries(before)) {
				expect(parseSync(file, code).errors).toEqual([]);
			}

			// the same URL always has the same content
			expect(after).toMatchObject(
				Object.fromEntries(Object.entries(before).filter(([file]) => file in after))
			);

			if (unrelated) expect(await build(used, { ...unrelated, minify })).toEqual(before);
		}
	);

	test('renames workers when the data changes in watch mode', { timeout: 60_000 }, async () => {
		await build('assets', { strategy: 'single' });

		const dir = '.svelte-kit/manifest-assets-single';
		const fallback = `${cwd}/${dir}/build/200.html`;
		fs.rmSync(fallback);

		const vite = fileURLToPath(new URL('./bin/vite.js', import.meta.resolve('vite/package.json')));
		const child = spawn(process.execPath, [vite, 'build', '--watch', '--mode', 'one'], {
			cwd,
			env: { ...process.env, APP_DIR: dir, BUNDLE_STRATEGY: 'single' }
		});

		try {
			await vi.waitFor(() => expect(fs.existsSync(fallback)).toBe(true), 20_000);
			const before = read_immutable(dir);

			fs.writeFileSync(`${cwd}/${dir}/assets/two.txt`, '');
			// new assets don't trigger a rebuild
			fs.appendFileSync(`${cwd}/${dir}/routes/+page.svelte`, 'edited');

			await vi.waitFor(() => {
				const after = read_immutable(dir);
				expect(after).toMatchObject(before);
				// the page and the worker
				expect(Object.values(after).filter((code) => code.includes('two.txt'))).toHaveLength(2);
			}, 20_000);
		} finally {
			child.kill();
		}
	});

	test(
		'includes the data in a fallback page with an inline bundle',
		{ timeout: 60_000 },
		async () => {
			await build('prerendered', { strategy: 'inline' });

			const pages = `${cwd}/.svelte-kit/manifest-prerendered-inline/build`;
			expect(fs.readFileSync(`${pages}/200.html`, 'utf-8')).toContain('mode/one');
			// `<a id="__sveltekit_manifest_prerendered__">` would become the value of the global
			expect(fs.readFileSync(`${pages}/mode/one.html`, 'utf-8')).not.toContain(
				'__sveltekit_manifest_'
			);
		}
	);
});
