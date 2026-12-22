import { expect, test, vi } from 'vitest';

const { cloudflare } = vi.hoisted(() => ({
	cloudflare: vi.fn((/** @type {any} */ _options) => [
		{
			name: 'vite-plugin-cloudflare:config',
			config: () => ({ environments: { ssr: {} } })
		}
	])
}));

vi.mock('@cloudflare/vite-plugin', () => ({ cloudflare }));

import { plugin_config } from './config.js';
import { create_stubs } from './platform.js';

test.each(/** @type {Array<number | false>} */ ([9300, false]))(
	'forwards `inspectorPort: %s` to the Cloudflare Vite plugin',
	(inspectorPort) => {
		plugin_config(() => {}, [], { worker: false, inspectorPort }, create_stubs());

		expect(cloudflare).toHaveBeenLastCalledWith(expect.objectContaining({ inspectorPort }));
	}
);
