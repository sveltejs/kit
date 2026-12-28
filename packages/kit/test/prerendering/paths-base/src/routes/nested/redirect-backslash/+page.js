import { redirect } from '@sveltejs/kit';

// browsers treat this as a link to another host, so it should not be prerendered
export function load() {
	redirect(307, '\\\\example.com/missing', { external: true });
}
