import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { expect } from '@playwright/test';
import { test } from '../../../utils.js';

/**
 * @param {import('@playwright/test').TestInfo} test_info
 * @param {{ config: string; options: string }} style
 */
function create_app(test_info, { config, options }) {
	// the app is created inside the test output directory so it resolves
	// dependencies from the test app's node_modules
	const root = test_info.outputPath('app');

	/** @param {string} file @param {string} content */
	const write = (file, content) => {
		const target = path.join(root, file);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.writeFileSync(target, content);
	};

	write('package.json', '{"type":"module"}');
	write(
		'src/app.html',
		'<!doctype html><html lang="en"><head><meta charset="utf-8" />%sveltekit.head%</head><body><div style="display: contents">%sveltekit.body%</div></body></html>'
	);
	write(
		'src/routes/+layout.svelte',
		'<script>let { children } = $props();</script><h1>Title</h1>{@render children()}<style>h1 { color: blue; }</style>'
	);
	write('src/routes/+page.svelte', '<p>Body</p><style>p { color: red; }</style>');
	write('src/routes/+page.js', 'export const prerender = true;');
	write(
		'vite.config.js',
		`import { sveltekit } from '@sveltejs/kit/vite';

export default {
	${config}
	plugins: [
		sveltekit({
			${options}
			adapter: {
				name: 'watch-test',
				adapt() {
					console.log('WATCH_BUILD_COMPLETED');
				}
			}
		})
	]
};
`
	);
	write(
		'watch.js',
		`import { createBuilder } from 'vite';

const builder = await createBuilder({ build: { watch: { buildDelay: 100 } } });
await builder.buildApp();
`
	);

	return root;
}

/** @param {string} root */
function start_watcher(root) {
	const child = spawn(process.execPath, ['watch.js'], {
		cwd: root,
		env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
		stdio: ['ignore', 'pipe', 'pipe']
	});

	let output = '';
	child.stdout.on('data', (data) => (output += data));
	child.stderr.on('data', (data) => (output += data));

	return {
		output: () => output,
		async close() {
			if (child.exitCode !== null || child.signalCode !== null) return;
			const closed = once(child, 'exit');
			child.kill();
			await closed;
		}
	};
}

/** @param {string} root */
function read_prerendered(root) {
	const html = fs.readFileSync(
		path.join(root, '.svelte-kit/output/prerendered/pages/index.html'),
		'utf8'
	);

	return {
		html,
		styles: Array.from(html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g), (match) => match[1]).join(
			'\n'
		)
	};
}

test.describe('build --watch inlines the combined stylesheet', () => {
	test.skip(({ javaScriptEnabled }) => !javaScriptEnabled || !!process.env.DEV);
	test.setTimeout(120_000);

	for (const { name, config, options, inline } of [
		{
			name: "bundleStrategy: 'inline'",
			config: '',
			options: "output: { bundleStrategy: 'inline' },",
			inline: true
		},
		{
			name: 'inlineStyleThreshold with cssCodeSplit: false',
			config: 'build: { cssCodeSplit: false },',
			options: 'inlineStyleThreshold: 1024,',
			inline: false
		}
	]) {
		// eslint-disable-next-line no-empty-pattern -- Playwright doesn't let us use `_` as a parameter name. It must be a destructured object
		test(name, async ({}, test_info) => {
			const root = create_app(test_info, { config, options });
			const watcher = start_watcher(root);

			/** @param {number} offset */
			const wait_for_build = async (offset) => {
				await expect
					.poll(() => watcher.output().slice(offset), {
						timeout: 60_000,
						message: 'watch build should complete'
					})
					.toContain('WATCH_BUILD_COMPLETED');

				return watcher.output().length;
			};

			try {
				let mark = await wait_for_build(0);

				const first = read_prerendered(root);
				expect(first.styles).toMatch(/h1\.svelte-[a-z0-9]+\s*\{\s*color:\s*(?:blue|#00f)/);
				expect(first.styles).toMatch(/p\.svelte-[a-z0-9]+\s*\{\s*color:\s*(?:red|#f00)/);

				if (inline) {
					const assets = path.join(root, '.svelte-kit/output/client/_app/immutable/assets');
					expect(fs.existsSync(assets) ? fs.readdirSync(assets) : []).toEqual([]);
					expect(first.html).not.toContain('rel="stylesheet"');
				} else {
					expect(first.html).toMatch(/<link[^>]*rel="stylesheet"[^>]*disabled[^>]*>/);
				}

				expect(fs.existsSync(path.join(root, '.svelte-kit/output/client/_app/version.json'))).toBe(
					true
				);

				const page = path.join(root, 'src/routes/+page.svelte');
				fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace('color: red', 'color: green'));
				mark = await wait_for_build(mark);

				const rebuilt = read_prerendered(root);
				expect(rebuilt.styles).toMatch(/p\.svelte-[a-z0-9]+\s*\{\s*color:\s*green/);
				expect(rebuilt.styles).not.toMatch(/p\.svelte-[a-z0-9]+\s*\{\s*color:\s*(?:red|#f00)/);
			} finally {
				await watcher.close();
			}
		});
	}
});
