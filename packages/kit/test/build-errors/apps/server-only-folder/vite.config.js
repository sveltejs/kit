import { sveltekit } from '@sveltejs/kit/vite';
import path from 'node:path';

/** @type {import('vite').UserConfig} */
const config = {
	plugins: [sveltekit()],
	resolve: {
		alias: process.env.SERVER_ALIAS ? { '#lib/blah/server': process.env.SERVER_ALIAS } : undefined
	},
	server: {
		fs: {
			allow: [path.resolve('../../../../src')]
		}
	}
};

export default config;
