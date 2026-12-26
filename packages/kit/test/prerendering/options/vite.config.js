import * as path from 'node:path';
import process from 'node:process';
import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '../../../../adapter-static/index.js';

/** @type {import('vitest/config').ViteUserConfigFnObject} */
const config = ({ mode }) => ({
	build: {
		minify: false
	},

	clearScreen: false,

	logLevel: 'silent',

	plugins: [
		sveltekit({
			adapter: adapter({
				fallback: '200.html',
				pages: process.env.OUT_DIR && `${process.env.OUT_DIR}/build`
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
				assets: process.env.ASSETS ?? 'public'
			},

			outDir: process.env.OUT_DIR,

			paths: {
				base: '/path-base',
				assets: 'https://cdn.example.com/stuff'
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
