import { expect, test } from 'vitest';
import { find_server_assets } from './find_server_assets.js';

/** @type {import('types').RouteData} */
const route = {
	id: '/api',
	parent: null,
	segment: 'api',
	pattern: /^\/api\/?$/,
	params: [],
	layout: null,
	error: null,
	leaf: null,
	page: null,
	endpoint: { file: 'api.js', page_options: null }
};

test.each([
	{
		name: 'includes assets of dynamically imported modules',
		routes: [route],
		server_manifest: {
			'api.js': { file: '', assets: ['static.txt'], dynamicImports: ['lazy.js'] },
			'lazy.js': { file: '', imports: ['_shared.js'], dynamicImports: ['lazier.js'] },
			'_shared.js': { file: '', assets: ['shared.txt'] },
			'lazier.js': { file: '', assets: ['lazier.txt'] }
		},
		expected: ['static.txt', 'shared.txt', 'lazier.txt']
	},
	{
		name: 'includes assets of remote functions',
		remotes: [{ hash: 'abc123', file: 'data.remote.js' }],
		server_manifest: {
			'sveltekit-remote:abc123': { file: 'chunks/remote-abc123.js', imports: ['_data.remote.js'] },
			'_data.remote.js': { file: '', assets: ['remote.txt'] }
		},
		expected: ['remote.txt']
	},
	{
		name: 'includes assets of param matchers',
		params: 'params.js',
		server_manifest: { 'params.js': { file: '', assets: ['params.txt'] } },
		expected: ['params.txt']
	},
	{
		name: 'handles chunks that import each other',
		routes: [route],
		server_manifest: {
			'api.js': { file: '', imports: ['_cycle.js'] },
			'_cycle.js': { file: '', assets: ['cycle.txt'], imports: ['api.js'] }
		},
		expected: ['cycle.txt']
	},
	{
		name: 'ignores files that are not part of the build',
		params: 'params.js',
		server_manifest: {},
		expected: []
	}
])('$name', ({ routes = [], remotes = [], params = null, server_manifest, expected }) => {
	const build_data = /** @type {import('types').BuildData} */ (
		/** @type {unknown} */ ({
			manifest_data: { hooks: { server: null, universal: null }, nodes: [], params },
			server_manifest
		})
	);

	expect(find_server_assets(build_data, routes, remotes).sort()).toEqual(expected.sort());
});
