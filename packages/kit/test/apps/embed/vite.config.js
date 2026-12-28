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
			adapter: {
				name: 'test-adapter',
				adapt() {},
				supports: { read: ({ config, route }) => config.read === route.id }
			},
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
