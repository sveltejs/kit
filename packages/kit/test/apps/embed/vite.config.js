import * as path from 'node:path';
import { sveltekit } from '@sveltejs/kit/vite';

/** @type {import('vite').UserConfig} */
const config = {
	build: {
		cssCodeSplit: false,
		minify: false
	},
	clearScreen: false,
	plugins: [
		sveltekit({
			// doesn't declare support for `read`
			adapter: { name: 'test-adapter', adapt() {} },
			embedded: true
		})
	],
	server: {
		fs: {
			allow: [path.resolve('../../../src')]
		}
	}
};

export default config;
