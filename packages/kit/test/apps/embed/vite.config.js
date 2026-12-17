import process from 'node:process';
import * as path from 'node:path';
import { sveltekit } from '@sveltejs/kit/vite';

/** @type {import('vite').UserConfig} */
const config = {
	build: {
		cssCodeSplit: false,
		minify: false
	},
	environments: process.env.SPLIT_CLIENT ? { client: { build: { cssCodeSplit: true } } } : {},
	clearScreen: false,
	plugins: [
		sveltekit({
			embedded: true,
			inlineStyleThreshold: process.env.INLINE_STYLES ? 1024 : 0
		})
	],
	server: {
		fs: {
			allow: [path.resolve('../../../src')]
		}
	}
};

export default config;
