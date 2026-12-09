import process from 'node:process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { isMainThread, threadId } from 'node:worker_threads';
import * as path from 'node:path';
import { sveltekit } from '@sveltejs/kit/vite';

if (!isMainThread) {
	mkdirSync('.custom-out-dir', { recursive: true });
	appendFileSync('.custom-out-dir/config-hooks', 'config loaded\n');
}

/** @type {import('vitest/config').ViteUserConfig} */
const config = {
	build: {
		minify: false,
		assetsInlineLimit: 0
	},
	clearScreen: false,
	plugins: [
		{
			name: 'record-config-hooks',
			config(_, { command }) {
				if (command !== 'build') return;
				mkdirSync('.custom-out-dir', { recursive: true });
				if (isMainThread) {
					writeFileSync('.custom-out-dir/config-hooks', '');
				} else {
					appendFileSync('.custom-out-dir/config-hooks', `${threadId}\n`);
				}
			}
		},
		sveltekit({
			compilerOptions: {
				experimental: {
					async: true
				}
			},
			csp: {
				directives: {
					'script-src': ['self'],
					'require-trusted-types-for': ['script'],
					'trusted-types': ['svelte-trusted-html']
				}
			},
			embedded: true,
			extensions: ['.jesuslivesineveryone', '.whokilledthemuffinman', '.svelte.md', '.svelte'],
			files: {
				src: 'source',
				assets: 'public',
				routes: 'source/pages',
				appTemplate: 'source/template.html',
				hooks: {
					client: 'source/hooks.client.js',
					server: 'source/hooks.server.js'
				},
				// while we specify a path for the service worker, we expect it to not exist in the test
				serviceWorker: 'source/service-worker'
			},
			appDir: '_wheee/nested',
			inlineStyleThreshold: 1024,
			outDir: '.custom-out-dir',
			paths: {
				base: '/path-base',
				// @ts-expect-error our env var string can't match the https template literal
				assets: process.env.PATHS_ASSETS,
				relative: process.env.PATHS_RELATIVE !== 'false'
			},
			env: {
				dir: './env-dir'
			},
			router: {
				resolution: /** @type {'client' | 'server'} */ (process.env.ROUTER_RESOLUTION) || 'client'
			}
		}),
		...(process.env.TEST_HTML_TRANSFORM_PLUGIN
			? [
					{
						name: process.env.TEST_HTML_TRANSFORM_PLUGIN,
						transformIndexHtml: () => undefined
					}
				]
			: [])
	],
	server: {
		fs: {
			allow: [path.resolve('../../../src')]
		}
	},
	test: {
		name: 'kit-vitest',
		include: ['./unit-test/*.spec.js'],
		setupFiles: [path.join(import.meta.dirname, '../../matchers.js')]
	}
};

export default config;
