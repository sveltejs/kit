import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'test-cloudflare-workers',
		compatibilityDate: '2026-11-13',
		env: {
			FOO: bindings.text('from cloudflare.config.ts'),
			SECRET: bindings.secret()
		}
	}
});
