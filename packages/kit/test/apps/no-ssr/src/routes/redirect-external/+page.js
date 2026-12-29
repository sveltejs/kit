import { redirect } from '@sveltejs/kit';

export function load() {
	redirect(302, 'https://example.com/sign-in', { external: true });
}
