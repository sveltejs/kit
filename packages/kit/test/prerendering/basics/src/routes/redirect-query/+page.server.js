import { redirect } from '@sveltejs/kit';

export function load() {
	redirect(307, '/encoding/query?tab=1');
}
