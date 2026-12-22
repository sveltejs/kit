import type { Config, CspSource } from '@sveltejs/kit/vite';

const sources: CspSource[] = ['self', 'data:', 'https://example.com'];
export const config: Config = { csp: { directives: { 'img-src': sources } } };

// @ts-expect-error A CSP source is not a boolean
export const invalid: CspSource = true;
