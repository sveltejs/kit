import * as path from 'node:path';
import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '../../../../adapter-static/index.js';

/** @type {import('vitest/config').ViteUserConfig} */
const config = {
	build: {
		minify: false,
		// disable inlining to test asset base path
		assetsInlineLimit: 0
	},

	clearScreen: false,

	logLevel: 'silent',

	plugins: [
		sveltekit({
			// the build runs from the parent directory, and adapters write relative to the working directory
			adapter: adapter({ pages: path.join(import.meta.dirname, 'build') }),

			paths: {
				base: '/path-base',
				relative: false
			}
		})
	],

	server: {
		fs: {
			allow: [path.resolve('../../../src')]
		}
	},
	test: {
		name: 'kit-prerendering-paths-base'
	}
};

export default config;
