import type { PlatformProxy } from './platform.js';

declare global {
	var __sveltekit_cloudflare_platform: PlatformProxy | undefined;
	var __sveltekit_cloudflare_platform_setup:
		| { servers: number; proxy: Promise<PlatformProxy> }
		| undefined;
}
