import { redirect } from '@sveltejs/kit';

// another app on the same origin, which should not be prerendered
export function load() {
	redirect(307, 'http://sveltekit-prerender/another-app', { external: true });
}
