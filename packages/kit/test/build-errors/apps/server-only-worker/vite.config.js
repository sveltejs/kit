import { sveltekit } from '@sveltejs/kit/vite';
import fs from 'node:fs';

/** @type {import('vite').Plugin} */
const loader = {
	name: 'pre-loader',
	enforce: 'pre',
	load(id) {
		if (id.endsWith('secret.js')) return fs.readFileSync(id, 'utf-8');
	}
};

export default {
	plugins: [sveltekit()],
	worker: {
		plugins: () => [loader]
	}
};
