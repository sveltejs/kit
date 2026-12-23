import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// this file needs a custom name so that the numerous test subprojects don't all pick it up
/** @param {string} specifier */
const mock = (specifier) => fileURLToPath(new URL(`./test/mocks/${specifier}.js`, import.meta.url));

// registers custom matchers such as `toThrowKitError` in every spec
const setupFiles = [fileURLToPath(new URL('./test/matchers.js', import.meta.url))];

const exclude = [
	'**/node_modules/**',
	'**/.svelte-kit/**',
	'**/.{idea,git,cache,output,temp}/**',
	'**/{karma,rollup,webpack,vite,vitest,jest,ava,babel,nyc,cypress,tsup,build}.config.*'
];

export default /** @satisfies {import('vitest/config').ViteUserConfig} */ ({
	plugins: [svelte({ compilerOptions: { experimental: { async: true } } })],
	define: {
		__SVELTEKIT_GLOBAL_NAME__: '"__sveltekit_test"',
		__SVELTEKIT_SERVER_TRACING_ENABLED__: false,
		__SVELTEKIT_APP_VERSION_POLL_INTERVAL__: 0,
		__SVELTEKIT_APP_VERSION_CHECKS_ENABLED__: false
	},
	server: {
		watch: {
			ignored: ['**/node_modules/**', '**/.svelte-kit/**']
		}
	},
	test: {
		alias: {
			// Order matters: vite prefix-matches with trailing-slash, so longer keys must
			// come first to avoid `$app/paths` matching `$app/paths/internal/client`.
			'#app/paths': mock('app-paths'),
			'$app/env': mock('app-env'),
			'$app/paths/internal/client': mock('app-paths-internal-client'),
			'$app/paths/internal/server': mock('app-paths-internal-server'),
			'<sveltekit:generated>/server.js': mock('generated-server')
		},
		projects: [
			{
				test: {
					name: 'kit-server-dev',
					setupFiles: [
						...setupFiles,
						fileURLToPath(new URL('./test/typescript-6.js', import.meta.url))
					],
					environment: 'node',
					include: ['src/**/*.spec.js'],
					exclude: [...exclude, 'src/**/*.svelte.spec.js', 'src/runtime/client/**/*.spec.js']
				}
			},
			{
				test: {
					name: 'kit-sync-typescript-7',
					// runs the `sync` tests again, with TypeScript 7 instead of TypeScript 6
					setupFiles: [
						...setupFiles,
						fileURLToPath(new URL('./test/typescript-7.js', import.meta.url))
					],
					environment: 'node',
					include: ['src/core/sync/**/*.spec.js'],
					exclude: [...exclude, 'src/core/sync/typescript/**'],
					// after the other projects, as the type generation tests write to the same directories
					sequence: { groupOrder: 1 }
				}
			},
			{
				resolve: {
					conditions: ['browser']
				},
				test: {
					name: 'kit-client-runtime',
					setupFiles,
					environment: 'jsdom',
					include: ['src/**/*.svelte.spec.js', 'src/runtime/client/**/*.spec.js'],
					exclude,
					// `forks` (child_process) accepts `--expose-gc`; `threads` (worker_threads) does not.
					pool: 'forks',
					execArgv: ['--expose-gc']
				}
			}
		]
	}
});
