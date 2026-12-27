import * as e from '../messages/server-errors.js';
import { SCHEME } from './url.js';

const patched = Symbol.for('sveltekit.dev.fetch');

export function patch_fetch() {
	const fetch = globalThis.fetch;

	// restarting the dev server would wrap fetch again
	if (patched in fetch) return;

	/** @type {typeof globalThis.fetch} */
	const dev_fetch = (info, init) => {
		if (typeof info === 'string' && !SCHEME.test(info)) {
			e.fetch_relative_url({ url: info });
		}

		return fetch(info, init);
	};

	globalThis.fetch = Object.assign(dev_fetch, { [patched]: true });
}
