import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import adapter from '@sveltejs/adapter-bun';
import fs from 'node:fs';

const buildOptions =
	process.env.ADVANCED_COMPILE === 'true'
		? {
				compile: {
					outfile: 'advanced-app',
					...(process.env.COMPILE_TARGET
						? {
								target: /** @type {import('bun').Build.CompileTarget} */ (
									process.env.COMPILE_TARGET
								)
							}
						: {})
				},
				minify: true,
				bytecode: true,
				sourcemap: /** @type {const} */ ('linked')
			}
		: process.env.COMPILE === 'true'
			? { compile: true }
			: {};

const bun = adapter({ envPrefix: 'MY_CUSTOM_', buildOptions });

export default defineConfig({
	build: {
		minify: false,
		sourcemap: true
	},
	plugins: [
		sveltekit({
			adapter: {
				...bun,
				async adapt(builder) {
					await bun.adapt(builder);
					// Simulate an error-reporting plugin deleting source maps after uploading them.
					if (!buildOptions.compile) {
						for (const file of fs.globSync('build/client/**/*.js.map')) fs.unlinkSync(file);
					}
				}
			}
		})
	]
});
