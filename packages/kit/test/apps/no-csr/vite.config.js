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
			inlineStyleThreshold: 1024,
			csp: {
				directives: {
					'script-src': ['self'],
					'require-trusted-types-for': ['script']
				}
			}
		})
	],
	server: {
		fs: {
			allow: [path.resolve('../../../src')]
		}
	}
};

export default config;
