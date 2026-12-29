import type { PlatformProxy } from 'wrangler';

declare global {
	var __sveltekit_cloudflare_platform: PlatformProxy | undefined;
	var __sveltekit_cloudflare_platform_setup:
		| { servers: number; key: string; proxy: Promise<PlatformProxy> }
		| undefined;
}
