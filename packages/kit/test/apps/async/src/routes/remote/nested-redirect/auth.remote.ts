import { resolve } from '$app/paths';
import { form, getRequestEvent, query } from '$app/server';
import { redirect } from '@sveltejs/kit';

export const login = form(() => {
	const { cookies } = getRequestEvent();
	cookies.set('nested-redirect-user', 'JohnDoe', { path: '/' });
	redirect(303, resolve('/remote/nested-redirect/nested/foo/bar'));
});

export const logout = form(() => {
	const { cookies } = getRequestEvent();
	cookies.delete('nested-redirect-user', { path: '/' });
	redirect(303, resolve('/remote/nested-redirect/login'));
});

export const logout_root_relative = form(() => {
	redirect(303, '/remote/nested-redirect/login');
});

export const logout_absolute = form(() => {
	const { cookies, url } = getRequestEvent();
	cookies.delete('nested-redirect-user', { path: '/' });
	redirect(303, new URL('/remote/nested-redirect/login', url.origin).href);
});

export const me = query(() => {
	const { locals } = getRequestEvent();
	return locals.nested_redirect_user ?? redirect(307, resolve('/remote/nested-redirect/login'));
});
