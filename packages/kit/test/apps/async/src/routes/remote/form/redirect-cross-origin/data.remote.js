import { form, query } from '$app/server';
import { redirect } from '@sveltejs/kit';

export const status = query(() => 'ready');

export const leave = form(() => {
	redirect(303, 'https://example.com/remote-form-redirect', { external: true });
});
