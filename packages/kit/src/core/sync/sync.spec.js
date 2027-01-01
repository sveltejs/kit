import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { expect, test } from 'vitest';
import { process_config, validate_config } from '../config/index.js';
import { load_explicit_env } from '../env.js';
import { relative_path } from '../../utils/filesystem.js';
import { posixify } from '../../utils/os.js';
import { create, env, update } from './sync.js';
import { write_app_types } from './write_app_types.js';
import create_manifest_data from './create_manifest_data/index.js';

test('generates client manifest imports relative to the project root', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'svelte-kit-sync-'));
	const component = path.join(root, 'src/routes/+page.svelte');

	fs.mkdirSync(path.dirname(component), { recursive: true });
	fs.writeFileSync(component, '');
	fs.writeFileSync(
		path.join(root, 'src/app.html'),
		'<!doctype html><html><head>%sveltekit.head%</head><body>%sveltekit.body%</body></html>'
	);

	try {
		const config = process_config(validate_config({}), root);
		const manifest_data = create_manifest_data(config, root);
		create(config, root, manifest_data, true);
		const index = manifest_data.nodes.findIndex(
			(node) => node.component === 'src/routes/+page.svelte'
		);
		const output = path.join(config.outDir, 'generated/build/client');
		const generated = fs.readFileSync(path.join(output, `nodes/${index}.js`), 'utf8');

		expect(generated).toBe(
			`export { default as component } from ${JSON.stringify(relative_path(`${output}/nodes`, component))};`
		);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test('generates a `never` Path type when there are no routes', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'svelte-kit-sync-'));

	try {
		const config = process_config(validate_config({}), root);
		write_app_types(config, create_manifest_data(config, root), root);
		const generated = fs.readFileSync(
			path.join(root, 'node_modules/$app/types/index.d.ts'),
			'utf8'
		);

		expect(generated).toContain('\t\tPath(): never;');
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test('explains circular imports through $app/env/private', async () => {
	const root = path.resolve(import.meta.dirname, '../../../test/apps/basics');
	const dir = fs.mkdtempSync(path.join(root, 'node_modules/.svelte-kit-env-'));
	const entry = path.join(dir, 'env.ts');

	fs.writeFileSync(
		entry,
		`import { defineEnvVars } from '@sveltejs/kit/env';
import './helper.js';
export const variables = defineEnvVars({ FOO: {} });
`
	);
	const helper = path.join(dir, 'helper.ts');
	fs.writeFileSync(helper, `import '$app/env/private';\n`);

	try {
		const config = process_config(validate_config({}), root);

		// the importer is found by the dependency scanner, and the stack would only point into Vite
		await expect(load_explicit_env(config, entry, root, 'development')).rejects.toThrowKitError(
			'env_circular_import',
			{
				contains: [`\`${posixify(path.relative(root, helper))}\``, '$app/env/private'],
				stackless: true
			}
		);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test('keeps the cause when src/env imports other $app modules', async () => {
	const root = path.resolve(import.meta.dirname, '../../../test/apps/basics');
	const dir = fs.mkdtempSync(path.join(root, 'node_modules/.svelte-kit-env-'));
	const entry = path.join(dir, 'env.ts');

	fs.writeFileSync(
		entry,
		`import '$app/navigation';
export const variables = {};
`
	);

	try {
		const config = process_config(validate_config({}), root);

		await expect(load_explicit_env(config, entry, root, 'development')).rejects.toThrowKitError(
			'env_app_import',
			{ stackless: false, cause: expect.any(Error) }
		);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test('makes $app/env modules importable without Vite', async () => {
	const root = fs.mkdtempSync(
		path.resolve(import.meta.dirname, '../../../test/apps/basics/node_modules/.svelte-kit-env-')
	);
	const entry = path.join(root, 'src/env.js');

	fs.mkdirSync(path.dirname(entry));
	fs.writeFileSync(
		entry,
		`import { defineEnvVars } from '@sveltejs/kit/env';
export const variables = defineEnvVars({
	SECRET: {},
	COUNT: { public: true, schema: Number }
});
`
	);
	fs.writeFileSync(
		path.join(root, 'script.js'),
		`import { building } from '$app/env';
import { SECRET } from '$app/env/private';
import { COUNT } from '$app/env/public';
console.log(JSON.stringify({ building, SECRET, COUNT }));
`
	);

	try {
		const config = process_config(validate_config({}), root);
		await env(config, entry, root, 'development');

		const output = execFileSync(process.execPath, [path.join(root, 'script.js')], {
			env: { ...process.env, SECRET: 'shh', COUNT: '42' },
			encoding: 'utf8'
		});

		expect(JSON.parse(output)).toEqual({ building: false, SECRET: 'shh', COUNT: 42 });
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test('requests a manifest rebuild if static analysis encounters a missing route file', () => {
	const manifest_data = /** @type {import('types').ManifestData} */ ({
		assets: [],
		hooks: { client: null, server: null, universal: null },
		nodes: [{ depth: 0, server: 'missing/+page.server.js' }],
		params: null,
		routes: []
	});

	const updated = update(
		/** @type {import('types').ValidatedConfig} */ (/** @type {unknown} */ ({})),
		manifest_data,
		path.join(import.meta.dirname, 'missing/+page.server.js'),
		import.meta.dirname
	);

	expect(updated).toBe(false);
});

test('produces the same result as a full sync when a module is saved', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'svelte-kit-sync-'));

	/**
	 * @param {string} file
	 * @param {string} content
	 */
	const write = (file, content) => {
		fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
		fs.writeFileSync(path.join(root, file), content);
	};

	/** @param {import('types').ManifestData} manifest_data */
	const get_result = ({ nodes, routes }) => ({
		page_options: [
			...nodes.map((node) => node.page_options),
			...routes.map((route) => route.endpoint?.page_options)
		],
		types: ['.svelte-kit/types', 'node_modules/$app/types'].flatMap((dir) =>
			fs
				.globSync(`${dir}/**/*.d.ts`, { cwd: root })
				.sort()
				.map((file) => [file, fs.readFileSync(path.join(root, file), 'utf-8')])
		)
	});

	try {
		write('src/app.html', '%sveltekit.head%%sveltekit.body%');
		write('src/routes/+layout.js', 'export const load = () => {};');
		write('src/routes/+page.svelte', '');
		write('src/routes/+page.js', 'export const load = () => {};');
		write('src/routes/blog/+layout.server.js', '');
		write('src/routes/blog/+page.svelte', '');
		write('src/routes/blog/+page.js', 'export const load = () => {};');
		write('src/routes/blog/[slug]/+page.svelte', '');
		write('src/routes/blog/[slug]/+page.js', 'export const load = () => {};');
		write('src/routes/api/+server.js', '');

		const config = process_config(validate_config({}), root);
		const manifest_data = create_manifest_data(config, root);
		create(config, root, manifest_data, false);

		for (const files of [
			{
				'src/routes/+layout.js':
					"export const trailingSlash = 'always'; export const load = () => {};"
			},
			// the layouts above need to know that a page no longer has a `load`
			{ 'src/routes/blog/[slug]/+page.js': 'export const prerender = true;' },
			{ 'src/routes/blog/+page.js': '' },
			// both files have changed by the time that the first of them is processed
			{
				'src/routes/blog/[slug]/+page.js': 'export const load = () => {};',
				'src/routes/blog/+page.js': 'export const load = () => {};'
			},
			// can't be analysed, which also affects the pages below it
			{ 'src/routes/blog/+layout.server.js': 'export const trailingSlash = get();' },
			{ 'src/routes/blog/[slug]/+page.js': 'export const ssr = false;' },
			{ 'src/routes/api/+server.js': "export const trailingSlash = 'ignore';" }
		]) {
			const before = get_result(manifest_data);

			for (const [file, content] of Object.entries(files)) write(file, content);
			for (const file of Object.keys(files)) {
				expect(update(config, manifest_data, path.join(root, file), root)).toBe(true);
			}

			const updated = get_result(manifest_data);
			expect(updated).not.toEqual(before);

			const fresh = create_manifest_data(config, root);
			create(config, root, fresh, false);
			expect(updated).toEqual(get_result(fresh));
		}
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test('only reads the modules that a saved file affects', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'svelte-kit-sync-'));
	const routes = path.join(root, 'src/routes');

	try {
		fs.mkdirSync(path.join(routes, 'about'), { recursive: true });
		fs.mkdirSync(path.join(routes, 'blog'));
		fs.writeFileSync(path.join(root, 'src/app.html'), '%sveltekit.head%%sveltekit.body%');
		fs.writeFileSync(path.join(routes, '+layout.js'), '');
		for (const route of ['about', 'blog']) {
			fs.writeFileSync(path.join(routes, route, '+page.svelte'), '');
			fs.writeFileSync(path.join(routes, route, '+page.js'), '');
		}

		const config = process_config(validate_config({}), root);
		const manifest_data = create_manifest_data(config, root);
		create(config, root, manifest_data, false);

		// reading this module now fails, which `update` reports by returning `false`
		fs.rmSync(path.join(routes, 'blog/+page.js'));

		expect(update(config, manifest_data, path.join(routes, 'blog/+page.svelte'), root)).toBe(true);
		expect(update(config, manifest_data, path.join(routes, 'about/+page.js'), root)).toBe(true);
		expect(update(config, manifest_data, path.join(routes, '+layout.js'), root)).toBe(false);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test('requests a manifest rebuild if type generation encounters a missing route file', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'svelte-kit-sync-'));
	const routes = path.join(root, 'src/routes');
	const server = 'src/routes/missing/+page.server.js';
	const universal = 'src/routes/missing/+page.js';

	const config = /** @type {import('types').ValidatedConfig} */ (
		/** @type {unknown} */ ({
			files: { params: path.join(root, 'src/params'), routes },
			moduleExtensions: ['.js', '.ts'],
			outDir: path.join(root, '.svelte-kit')
		})
	);
	const outdir = path.join(config.outDir, 'types', path.relative(root, routes), 'missing');
	fs.mkdirSync(outdir, { recursive: true });
	fs.mkdirSync(path.join(routes, 'missing'), { recursive: true });
	fs.writeFileSync(path.join(root, server), '');

	const leaf = /** @type {import('types').PageNode} */ ({ depth: 0, server, universal });
	const manifest_data = /** @type {import('types').ManifestData} */ ({
		assets: [],
		hooks: { client: null, server: null, universal: null },
		nodes: [{ depth: 0, server }], // no `universal`, so that the missing file is first read by write_types
		params: null,
		routes: [
			{
				id: '/missing',
				parent: null,
				segment: 'missing',
				pattern: /^\/missing\/?$/,
				params: [],
				layout: null,
				error: null,
				leaf,
				page: { layouts: [], errors: [], leaf: 0 },
				endpoint: null
			}
		]
	});

	try {
		expect(update(config, manifest_data, path.join(root, server), root)).toBe(false);
		expect(fs.existsSync(path.join(outdir, '$types.d.ts'))).toBe(false);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});
