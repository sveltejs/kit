import { match } from '$app/paths';
import { getRequestEvent, query } from '$app/server';

export const match_url = query(async () => {
	const url = new URL('/remote', getRequestEvent().request.url);
	return (await match(url))?.id;
});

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
