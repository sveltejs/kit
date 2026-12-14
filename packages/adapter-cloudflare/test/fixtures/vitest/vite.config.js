import process from 'node:process';
import adapter from '../../../index.js';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [sveltekit({ adapter: adapter({ worker: process.env.VITEST !== 'true' }) })],
	test: { include: ['test.js'] }
});
