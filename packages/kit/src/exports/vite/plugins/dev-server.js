/** @import { Plugin } from 'vite' */
/** @import { ValidatedConfig } from 'types' */
import { exactRegex } from '@rolldown/pluginutils';
import { DEV_REPORT_ERROR_EVENT } from '../../../constants.js';
import { runtime_directory } from '../../../core/utils.js';
import { report_load_error } from '../dev/generate_manifest.js';

/**
 * Gives Vite environments other than `ssr` the dev server that renders requests outside
 * the Vite process, when they import `@sveltejs/kit/adapter/server`, and what only the
 * Vite process knows
 * @param {ValidatedConfig} svelte_config
 * @param {() => { vite: typeof import('vite'); root: string }} get_config
 * @returns {Plugin}
 */
export function plugin_dev_server(svelte_config, get_config) {
	return {
		name: 'vite-plugin-sveltekit-dev-server',
		apply: 'serve',

		applyToEnvironment(environment) {
			// the ssr environment runs in the vite process, where sveltekit renders requests itself
			return (
				!!svelte_config.adapter?.dev?.respond &&
				environment.config.consumer === 'server' &&
				environment.name !== 'ssr'
			);
		},

		configureServer(server) {
			if (!svelte_config.adapter?.dev?.respond) return;

			for (const environment of Object.values(server.environments)) {
				// the ssr environment runs in the vite process and reports errors itself
				if (environment.config.consumer !== 'server' || environment.name === 'ssr') continue;

				environment.hot.on(DEV_REPORT_ERROR_EVENT, (error) => {
					report_load_error(get_config().vite, server, error);
				});
			}
		},

		resolveId: {
			// before vite resolves it to the package export
			order: 'pre',
			filter: { id: exactRegex('@sveltejs/kit/adapter/server') },
			handler() {
				return `${runtime_directory}/server/dev_instance.js`;
			}
		}
	};
}
