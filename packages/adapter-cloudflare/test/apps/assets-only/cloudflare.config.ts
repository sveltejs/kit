import { defineConfig } from '@cloudflare/config';

export default defineConfig({
	worker: {
		name: 'test-cloudflare-assets-only',
		compatibilityDate: '2026-11-13'
	}
});
