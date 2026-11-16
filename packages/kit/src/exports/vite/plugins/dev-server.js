/** @import { Plugin } from 'vite' */
/** @import { ValidatedConfig } from 'types' */
import { exactRegex } from '@rolldown/pluginutils';
import { runtime_directory } from '../../../core/utils.js';

/**
 * Gives Vite environments other than `ssr` the dev server that renders requests outside
 * the Vite process, when they import `@sveltejs/kit/adapter/server`
 * @param {ValidatedConfig} svelte_config
 * @returns {Plugin}
 */
export function plugin_dev_server(svelte_config) {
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
