import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, assert, beforeAll, describe, test } from 'vitest';
import {
	create_function_as_string,
	find_deps,
	generate_placeholder,
	get_server_files,
	read_vite_manifest,
	resolve_css_minify
} from './utils.js';
import { fix_css_urls } from '../../../utils/css.js';
import { escape_for_interpolation } from '../../../utils/escape.js';

describe('dynamic URL paths in CSS', () => {
	const assets_path = './_app/immutable/assets';
	const base_path = '.';

	test.each([
		{
			name: 'escapes backslashes',
			input: "div:after { content: '\\s'; } div { background: url(./image.png); }",
			expected:
				"div:after { content: '\\s'; } div { background: url(./_app/immutable/assets/image.png); }"
		},
		{
			name: 'escapes backticks',
			input: '.prose :where(code)::before { content: "`"; } div { background: url(./image.png); }',
			expected:
				'.prose :where(code)::before { content: "`"; } div { background: url(./_app/immutable/assets/image.png); }'
		},
		{
			name: 'escapes dollar expressions',
			input: 'div { content: "${not_a_placeholder}"; } div { background: url(./image.png); }',
			expected:
				'div { content: "${not_a_placeholder}"; } div { background: url(./_app/immutable/assets/image.png); }'
		},
		{
			name: 'does not escape injected placeholder expressions',
			input: '.prose code::before { content: "`"; } .bg { background: url(./image.png); }',
			expected:
				'.prose code::before { content: "`"; } .bg { background: url(./_app/immutable/assets/image.png); }'
		},
		{
			name: 'does not modify user content',
			input:
				'.prose code::before { content: "__SVELTEKIT_ASSETS_r76awaqeqbk0__"; } .bg { background: url(./image.png); }',
			expected:
				'.prose code::before { content: "__SVELTEKIT_ASSETS_r76awaqeqbk0__"; } .bg { background: url(./_app/immutable/assets/image.png); }'
		}
	])('$name', ({ input, expected }) => {
		const assets_placeholder = generate_placeholder(input, 'ASSETS');
		const base_placeholder = generate_placeholder(input, 'BASE');

		const transformed_css = fix_css_urls({
			css: input,
			vite_assets: new Set(['image.png']),
			static_assets: new Set(['image_2.png']),
			paths_assets: assets_placeholder,
			base: base_placeholder,
			static_asset_prefix: '../../../'
		});

		const escaped = escape_for_interpolation(transformed_css, [
			{
				placeholder: assets_placeholder,
				replacement: '${assets}'
			},
			{
				placeholder: base_placeholder,
				replacement: '${base}'
			}
		]);

		const code = create_function_as_string('css', ['assets', 'base'], escaped);

		const output = eval(`(${code})('${assets_path}', '${base_path}')`);
		assert.equal(output, expected);
	});
});

describe('find_deps', () => {
	test('includes static imports of a chunk first reached through a dynamic import', () => {
		/** @type {import('vite').Manifest} */
		const manifest = {
			'entry.js': { file: 'entry.js', isEntry: true, imports: ['_a.js', '_b.js'] },
			'_a.js': { file: 'a.js', dynamicImports: ['_c.js'] },
			'_b.js': { file: 'b.js', imports: ['_c.js'] },
			'_c.js': { file: 'c.js', imports: ['_d.js'] },
			'_d.js': { file: 'd.js', css: ['d.css'] }
		};

		const { imports, stylesheet_map } = find_deps(manifest, 'entry.js', true, '.');

		assert.deepEqual(imports.sort(), ['a.js', 'b.js', 'c.js', 'd.js', 'entry.js']);
		assert.deepEqual(Array.from(stylesheet_map.get('entry.js')?.css ?? []), ['d.css']);
		assert.deepEqual(Array.from(stylesheet_map.get('_c.js')?.css ?? []), ['d.css']);
	});
});

describe('resolve_css_minify', () => {
	test.each([
		{ name: 'uses a user-set cssMinify', build: { cssMinify: 'esbuild' }, expected: 'esbuild' },
		{
			name: 'uses cssMinify: lightningcss',
			build: { cssMinify: 'lightningcss' },
			expected: 'lightningcss'
		},
		{ name: 'uses cssMinify: false', build: { cssMinify: false }, expected: false },
		{
			name: 'prefers cssMinify over minify',
			build: { cssMinify: 'esbuild', minify: false },
			expected: 'esbuild'
		},
		{ name: 'minifies when nothing is set', build: undefined, expected: true },
		{ name: 'minifies when only unrelated build options are set', build: {}, expected: true },
		{ name: 'follows minify: false', build: { minify: false }, expected: false },
		{ name: 'follows minify: terser', build: { minify: 'terser' }, expected: true }
	])('$name', ({ build, expected }) => {
		assert.equal(resolve_css_minify(/** @type {any} */ (build)), expected);
	});
});

test('get_server_files names every file after its place in the app', () => {
	const root = path.resolve('/app');
	const files = get_server_files(
		/** @type {any} */ ({
			nodes: [
				{ component: '../kit/layout.svelte' },
				{ component: 'src/routes/[x]/+page.svelte', universal: 'src/routes/[x]/+page.js' }
			],
			routes: [{ endpoint: null }, { endpoint: { file: 'src/routes/api/+server.js' } }],
			params: 'src/params.js',
			hooks: { server: 'src/hooks.server.js', universal: null }
		}),
		/** @type {any} */ ({ files: { routes: path.join(root, 'src/routes') } }),
		root
	);

	assert.deepEqual(files, {
		'entries/endpoints/api/+server': path.join(root, 'src/routes/api/+server.js'),
		'entries/fallbacks/layout.svelte': path.resolve(root, '../kit/layout.svelte'),
		'entries/pages/[x]/+page.svelte': path.join(root, 'src/routes/[x]/+page.svelte'),
		'entries/pages/[x]/+page': path.join(root, 'src/routes/[x]/+page.js'),
		'entries/params': path.join(root, 'src/params.js'),
		'entries/hooks.server': path.join(root, 'src/hooks.server.js')
	});
});

describe('read_vite_manifest', () => {
	const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kit-vite-manifest-')));
	const root = path.join(tmp, 'app');
	const manifest_file = path.join(tmp, 'manifest.json');
	const chunk = { file: 'api.js' };

	beforeAll(() => {
		fs.mkdirSync(path.join(root, 'shared'), { recursive: true });
		fs.writeFileSync(path.join(root, 'shared/+server.js'), '');
		fs.mkdirSync(path.join(root, 'src/routes'), { recursive: true });
		fs.writeFileSync(path.join(root, 'src/params.js'), '');
		fs.symlinkSync(path.join(root, 'shared'), path.join(root, 'src/routes/api'), 'junction');
		fs.writeFileSync(manifest_file, JSON.stringify({ 'shared/+server.js': chunk }));
	});

	afterAll(() => {
		fs.rmSync(tmp, { recursive: true, force: true });
	});

	test('adds symlinked files by their own path', () => {
		const files = ['src/routes/api/+server.js'];
		assert.deepEqual(read_vite_manifest(manifest_file, files, root), {
			'shared/+server.js': chunk,
			'src/routes/api/+server.js': chunk
		});
	});

	test('leaves out files that are not part of the build', () => {
		assert.deepEqual(read_vite_manifest(manifest_file, ['src/params.js'], root), {
			'shared/+server.js': chunk
		});
	});
});
