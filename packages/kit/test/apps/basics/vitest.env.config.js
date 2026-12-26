import { mergeConfig } from 'vitest/config';
import config from './vite.config.js';

export default mergeConfig(config, {
	resolve: { conditions: ['browser'] },
	test: {
		name: 'kit-jsdom-env',
		environment: 'jsdom',
		browser: { enabled: false }
	}
});
