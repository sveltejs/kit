import { expect, test, vi } from 'vitest';
import { match } from './server.js';

vi.mock('./internal/server.js', () => ({ base: '/café' }));
vi.mock('../../server/internal.js', () => ({
	manifest: {
		routes: [{ id: '/', pattern: /^\/$/, params: [] }],
		matchers: () => Promise.resolve({})
	}
}));

const reroute = vi.fn();
vi.mock('<sveltekit:generated>/server.js', () => ({
	get_hooks: () => Promise.resolve({ reroute })
}));

test('match checks the base before and after rerouting without a request', async () => {
	expect(await match('/café2/')).toBeNull();
	expect(reroute).not.toHaveBeenCalled();

	expect(await match('/caf%C3%A9')).toEqual({ id: '/', params: {} });
	reroute.mockReturnValueOnce('/');
	expect(await match('/café/page')).toBeNull();
});
