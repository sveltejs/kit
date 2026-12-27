import { resolve } from '$app/paths';
import { form, getRequestEvent, query } from '$app/server';
import { redirect } from '@sveltejs/kit';

export const login = form(() => {
	const { cookies } = getRequestEvent();
	cookies.set('nested-redirect-user', '1', { path: '/' });
	redirect(303, resolve('/nested-redirect/a/b'));
});

export const logout = form(() => {
	const { cookies } = getRequestEvent();
	cookies.delete('nested-redirect-user', { path: '/' });
	redirect(303, resolve('/nested-redirect/login'));
});

export const me = query(() => {
	const { cookies } = getRequestEvent();
	return cookies.get('nested-redirect-user')
		? true
		: redirect(307, resolve('/nested-redirect/login'));
});
