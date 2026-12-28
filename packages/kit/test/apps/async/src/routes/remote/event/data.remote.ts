import { match, resolve } from '$app/paths';
import { getRequestEvent, prerender, query } from '$app/server';

export const match_path = query(async () => (await match('remote'))?.id);

export const resolve_path = query(() => resolve('/remote'));

export const match_path_prerendered = prerender(async () => (await match('remote'))?.id ?? null);

export const resolve_path_prerendered = prerender(() => resolve('/remote'));

export const get_event = query(() => {
	const event = getRequestEvent();
	const results: string[] = [];

	for (const property of ['url', 'params', 'route'] as const) {
		try {
			results.push(`${property}: ${String(event[property])}`);
		} catch (error) {
			results.push((error as Error).message);
		}
	}

	return results.join(' | ');
});
