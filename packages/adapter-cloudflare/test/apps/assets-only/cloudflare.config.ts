import { defineConfig } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'test-cloudflare-assets-only',
		compatibilityDate: '2026-11-13'
	}
});
