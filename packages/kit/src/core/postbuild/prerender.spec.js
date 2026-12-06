/** @import { ServerMetadataRoute } from 'types' */
import { beforeEach, expect, test, vi } from 'vitest';
import { validate_config } from '../config/index.js';
import prerender from './prerender.js';

const run = vi.hoisted(() =>
	vi.fn((/** @type {any} */ _options) => Promise.resolve('worker result'))
);
vi.mock('../../utils/fork.js', () => ({ forked: () => run }));

/** @returns {Parameters<typeof prerender>[0]} */
function options() {
	return {
		hash: false,
		out: '',
		manifest_path: 'must-not-be-imported.js',
		metadata: { nodes: [], routes: new Map(), remotes: new Map(), has_reroute: false },
		verbose: false,
		env: {},
		config: validate_config({}),
		vite_config_file: undefined,
		root: '',
		mode: 'production',
		is_tty: false
	};
}

/**
 * @param {ServerMetadataRoute['prerender']} prerender
 * @param {string[]} [entries]
 * @returns {ServerMetadataRoute}
 */
function route(prerender, entries) {
	return {
		config: {},
		api: { methods: [] },
		page: { methods: [] },
		methods: [],
		prerender,
		entries
	};
}

beforeEach(() => run.mockClear());

test('returns empty results and preserves explicit false without starting a worker', async () => {
	const opts = options();
	opts.metadata.routes.set('/page', route(false));
	opts.metadata.routes.set('/endpoint', route(undefined));
	opts.metadata.remotes.set('remote', new Map([['query', { type: 'query', dynamic: true }]]));

	expect(await prerender(opts)).toEqual({
		prerendered: { pages: new Map(), assets: new Map(), redirects: new Map(), paths: [] },
		prerender_map: new Map([['/page', false]])
	});
	expect(run).not.toHaveBeenCalled();
});

test.each(['true', 'auto', 'entries', 'hash', 'remote'])(
	'does not skip prerender work: %s',
	async (kind) => {
		const opts = options();
		if (kind === 'true') opts.metadata.routes.set('/', route(true));
		if (kind === 'auto') opts.metadata.routes.set('/', route('auto'));
		if (kind === 'entries') opts.metadata.routes.set('/[slug]', route(false, ['/hello']));
		if (kind === 'hash') opts.hash = true;
		if (kind === 'remote') {
			opts.metadata.remotes.set('remote', new Map([['fn', { type: 'prerender', dynamic: false }]]));
		}

		await prerender(opts);
		expect(run).toHaveBeenCalledOnce();
		expect(run.mock.calls[0][0].config).toEqual(structuredClone(run.mock.calls[0][0].config));
	}
);
