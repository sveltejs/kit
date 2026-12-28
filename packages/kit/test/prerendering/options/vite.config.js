import * as path from 'node:path';
import process from 'node:process';
import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '../../../../adapter-static/index.js';

// some tests build a different app
const app_dir = process.env.APP_DIR;

/** @type {import('vitest/config').ViteUserConfigFnObject} */
const config = ({ mode }) => ({
	build: {
		minify: !!process.env.MINIFY
	},

	clearScreen: false,

	logLevel: 'silent',

	plugins: [
		sveltekit({
			adapter: adapter({
				fallback: '200.html',
				pages: app_dir && `${app_dir}/build`,
				strict: !app_dir
			}),

			compilerOptions: {
				experimental: {
					async: true
				}
			},

			csp: {
				directives: {
					'script-src': ['self']
				}
			},

			files: {
				assets: app_dir ? `${app_dir}/assets` : 'public',
				routes: app_dir && `${app_dir}/routes`,
				serviceWorker: app_dir && `${app_dir}/service-worker.js`
			},

			outDir: app_dir && `${app_dir}/out`,

			output: {
				bundleStrategy: /** @type {'split' | 'single' | 'inline' | undefined} */ (
					process.env.BUNDLE_STRATEGY
				)
			},

			paths: {
				base: '/path-base',
				// can't be combined with a service worker
				assets: app_dir ? '' : 'https://cdn.example.com/stuff'
			},

			prerender: {
				// nothing links to this route
				entries: ['*', `/mode/${mode}`]
			},

			version: {
				name: 'test'
			}
		})
	],

	server: {
		fs: {
			allow: [path.resolve('../../../src')]
		}
	},
	test: {
		name: 'kit-prerendering-options'
	}
});

export default config;
