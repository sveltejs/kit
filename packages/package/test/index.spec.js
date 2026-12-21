import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import process from 'node:process';
import { join, resolve } from 'node:path';

import prettier from 'prettier';
import { test, expect } from 'vitest';

import { build, watch } from '../src/index.js';
import { load_config } from '../src/config.js';
import { _create_validator } from '../src/validate.js';
import { resolve_aliases } from '../src/utils.js';
import { walk } from '../src/filesystem.js';

const original_cwd = process.cwd();

/**
 * @param {string} path
 * @param {Partial<import('../src/types.js').Options>} [options]
 */
async function test_make_package(path, options) {
	const cwd = join(import.meta.dirname, 'fixtures', path);
	const ewd = join(cwd, 'expected');
	const output = join(cwd, 'dist');

	process.chdir(cwd);
	const config = await load_config();
	process.chdir(original_cwd);

	const input = resolve(cwd, config.files?.lib ?? 'src/lib');

	await build({
		cwd,
		input,
		output,
		preserve_output: false,
		types: true,
		config,
		...options
	});

	const expected_files = walk(ewd).sort();
	const actual_files = walk(output).sort();

	expect(actual_files).toEqual(expected_files);

	for (const file of actual_files) {
		const expected = fs.readFileSync(join(ewd, file));
		const actual = fs.readFileSync(join(output, file));
		const err_msg = `Expected equal file contents for ${file} in ${path}`;

		if (file.endsWith('.ts') || file.endsWith('.js')) {
			const format = { parser: 'typescript' };
			expect(await prettier.format(actual.toString(), format), err_msg).toBe(
				await prettier.format(expected.toString(), format)
			);
		} else {
			expect(actual, err_msg).toEqual(expected);
		}
	}
}

test.each([
	{ dir: 'errors/no-lib-folder', message: /no-lib-folder[/\\]src[/\\]lib does not exist/ },
	{ dir: 'fixtures/malformed', message: /broken\.ts/ },
	{ dir: 'fixtures/malformed-svelte', message: /Broken\.svelte/ }
])('reports build errors [$dir]', async ({ dir, message }) => {
	const cwd = join(import.meta.dirname, dir);
	await expect(
		build({
			cwd,
			input: 'src/lib',
			output: 'dist',
			types: true,
			config: {},
			preserve_output: false
		})
	).rejects.toThrow(message);
});

test('create package with javascript', async () => {
	// should also preserve filename casing
	// should also correctly handle nested folders
	await test_make_package('javascript');
});

test('create package with the only jsconfig above the package root', async () => {
	await test_make_package('config-above-root/lib');
});

test('create an ESNext package with typed JavaScript and TypeScript component props', async () => {
	await test_make_package('typescript-esnext');

	const manifest = createRequire(import.meta.url).resolve('typescript/package.json');
	const tsc = join(manifest, '../bin/tsc');
	const result = spawnSync(process.execPath, [tsc, '-p', 'consumer.json'], {
		cwd: join(import.meta.dirname, 'fixtures/typescript-esnext'),
		encoding: 'utf8'
	});
	expect(result.status, result.stdout + result.stderr).toBe(0);
});

test('create a NodeNext package without rewriting import.meta.glob by default', async () => {
	await test_make_package('typescript-nodenext');
});

test('create package with .ts extension rewrites, including for aliases', async () => {
	await test_make_package('typescript-ts-extension-rewrites');
});

// only run this test in newer Node versions
// TODO: remove after dropping support for Node < 22.18
const [major, minor] = process.versions.node.split('.', 2).map((str) => +str);
const has_ts_support = major > 22 || (major === 22 && minor >= 18);

if (has_ts_support) {
	test('create package with typescript using nodenext and svelte.config.ts', async () => {
		await test_make_package('typescript-svelte-config');
	});
}

test('create package and assets are not tampered', async () => {
	await test_make_package('assets');
});

test('create package with emitTypes settings disabled', async () => {
	await test_make_package('emitTypes-false', { types: false });
});

test('Custom lib folder with #lib import', async () => {
	const cwd = join(import.meta.dirname, 'fixtures', 'svelte-kit');
	await test_make_package('svelte-kit', { input: resolve(cwd, 'src/kitlib') });
});

test('create package with declaration map', async () => {
	await test_make_package('typescript-declaration-map');
});

test('create package with tsconfig specified', async () => {
	await test_make_package('tsconfig-specified', { tsconfig: 'tsconfig.build.json' });
});

// chokidar doesn't fire events in github actions :shrug:
if (!process.env.CI) {
	test('watches for changes', async () => {
		const cwd = join(import.meta.dirname, 'watch');

		process.chdir(cwd);
		const config = await load_config();
		process.chdir(original_cwd);

		const { ready, settled, close } = await watch({
			cwd,
			input: 'src/lib',
			output: 'package',
			preserve_output: false,
			types: true,
			config
		});

		/** @param {string} file */
		function compare(file) {
			expect(read(`package/${file}`)).toEqual(read(`expected/${file}`));
		}

		/** @param {string} file */
		function read(file) {
			return fs.readFileSync(join(import.meta.dirname, 'watch', file), 'utf-8');
		}

		/**
		 * @param {string} file
		 * @param {string} data
		 */
		function write(file, data) {
			return fs.writeFileSync(join(import.meta.dirname, 'watch', file), data);
		}

		/** @param {string} file */
		function remove(file) {
			const filepath = join(import.meta.dirname, 'watch', file);
			if (fs.existsSync(filepath)) fs.unlinkSync(filepath);
		}

		try {
			await ready;

			// completes initial build
			compare('src/index.js');

			const index = join(cwd, 'package/src/index.js');
			const modified = fs.statSync(index).mtimeMs;

			// processes a .js file
			write('src/lib/a.js', "export const a = 'a';");
			await settled();
			compare('src/a.js');
			compare('types/a.d.ts');

			// processes a .ts file
			write('src/lib/b.ts', "export const b = 'b';");
			await settled();
			compare('src/b.js');
			compare('types/b.d.ts');
			expect(fs.statSync(index).mtimeMs).toBe(modified);

			// removes the compiled module and its declaration
			remove('src/lib/b.ts');
			await settled();
			expect(fs.existsSync(join(cwd, 'package/types/b.d.ts'))).toBe(false);
			expect(fs.existsSync(join(cwd, 'package/src/b.js'))).toBe(false);

			// keeps the output when a .ts file is renamed to .js
			write('src/lib/c.ts', "export const c = 'c';");
			await settled();
			fs.renameSync(join(cwd, 'src/lib/c.ts'), join(cwd, 'src/lib/c.js'));
			await settled();
			expect(fs.existsSync(join(cwd, 'package/src/c.js'))).toBe(true);
			remove('src/lib/c.js');
			await settled();

			// processes a Svelte file
			write('src/lib/Test.svelte', '<script lang="ts">export let answer: number</script>');
			await settled();
			compare('src/Test.svelte');
			compare('types/Test.d.svelte.ts');

			// processes nested directory renames
			fs.mkdirSync(join(cwd, 'src/lib/nested'));
			write('src/lib/nested/Nested.svelte', '<p>nested</p>');
			await settled();
			expect(read('package/src/nested/Nested.svelte')).toBe('<p>nested</p>');

			fs.renameSync(join(cwd, 'src/lib/nested'), join(cwd, 'src/lib/renamed'));
			await settled();
			expect(fs.existsSync(join(cwd, 'package/src/nested/Nested.svelte'))).toBe(false);
			expect(read('package/src/renamed/Nested.svelte')).toBe('<p>nested</p>');
			expect(fs.existsSync(join(cwd, 'package/types/nested/Nested.d.svelte.ts'))).toBe(false);

			remove('src/lib/renamed/Nested.svelte');
			await settled();
			expect(fs.existsSync(join(cwd, 'package/src/renamed/Nested.svelte'))).toBe(false);
			compare('src/index.js');

			// doesn't crash on an error
			write('src/lib/post-error.svelte', '<button on:={foo}>click me</button>');
			await settled();

			// recovers on subsequent change
			write('src/lib/post-error.svelte', '<button on:click={foo}>click me</button>');
			await settled();
			compare('src/post-error.svelte');
		} finally {
			await close();

			remove('src/lib/Test.svelte');
			remove('src/lib/a.js');
			remove('src/lib/b.ts');
			remove('src/lib/c.ts');
			remove('src/lib/c.js');
			remove('src/lib/post-error.svelte');
			fs.rmSync(join(cwd, 'src/lib/nested'), { recursive: true, force: true });
			fs.rmSync(join(cwd, 'src/lib/renamed'), { recursive: true, force: true });
		}
	}, 30_000);
}

/**
 * @param {string[]} actual
 * @param {string[]} expected
 */
function has_warnings(actual, expected) {
	expect(actual.length).toEqual(expected.length);
	expect(
		actual.filter((warning) => expected.some((str) => warning.startsWith(str))).length
	).toEqual(expected.length);
}

test('validates package (1)', () => {
	const { analyse_code, validate } = _create_validator();
	analyse_code('src/lib/index.js', 'export const a = 1;import.meta.env;');
	analyse_code('src/lib/C.svelte', '');
	const warnings = validate({});

	has_warnings(warnings, [
		'No `exports` field found in `package.json`, please provide one.',
		'Avoid usage of `import.meta.env` in your code',
		'You are using Svelte components or Svelte-specific imports in your code, but you have not declared a dependency on `svelte` in your `package.json`. '
	]);
});

test('validates package (2)', () => {
	const { analyse_code, validate } = _create_validator();
	analyse_code('src/lib/C.svelte', '');
	const warnings = validate({
		exports: { '.': './dist/src/C.svelte' },
		peerDependencies: { svelte: '^3.55.0' }
	});

	has_warnings(warnings, [
		'You are using Svelte files, but did not declare a `svelte` condition in one of your `exports` in your `package.json`. '
	]);
});

test('validates package (all ok 1)', () => {
	const { analyse_code, validate } = _create_validator();
	analyse_code('src/lib/C.svelte', '');
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/C.svelte' } },
		peerDependencies: { svelte: '^3.55.0' }
	});

	expect(warnings.length).toEqual(0);
});

test('validates package (all ok 2)', () => {
	const { analyse_code, validate } = _create_validator();
	analyse_code('src/lib/C.svelte', '');
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/C.svelte' } },
		peerDependencies: { svelte: '^3.55.0' },
		svelte: './dist/src/C.svelte'
	});

	expect(warnings.length).toEqual(0);
});

test('warns about .server. files that do not import $app/server', () => {
	const { analyse_code, validate } = _create_validator();
	analyse_code('utils.server.js', 'export const x = 1;');
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/index.js' } },
		peerDependencies: { svelte: '^3.55.0' }
	});

	has_warnings(warnings, [
		'The following server-only files do not import `$app/server` or `$app/env/private`:\n- utils.server.js\n' +
			'These files will not be blocked from being imported on the client.'
	]);
});

test('warns about files in a server directory that do not import $app/server', () => {
	const { analyse_code, validate } = _create_validator();
	analyse_code('server/db.js', 'export const db = null;');
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/index.js' } },
		peerDependencies: { svelte: '^3.55.0' }
	});

	has_warnings(warnings, [
		'The following server-only files do not import `$app/server` or `$app/env/private`:\n- server/db.js\n' +
			'These files will not be blocked from being imported on the client.'
	]);
});

test('does not warn about server files that import $app/server', () => {
	const { analyse_code, validate } = _create_validator();
	analyse_code('utils.server.js', `import '$app/server';`);
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/index.js' } },
		peerDependencies: { svelte: '^3.55.0', '@sveltejs/kit': '^2.0.0' }
	});

	expect(warnings.length).toEqual(0);
});

test('does not warn about server files that import $app/env/private', () => {
	const { analyse_code, validate } = _create_validator();
	analyse_code('server/db.js', `import { env } from '$app/env/private';`);
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/index.js' } },
		peerDependencies: { svelte: '^3.55.0', '@sveltejs/kit': '^2.0.0' }
	});

	expect(warnings.length).toEqual(0);
});

test('does not warn about server files when there are none', () => {
	const { validate } = _create_validator();
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/index.js' } },
		peerDependencies: { svelte: '^3.55.0' }
	});

	expect(warnings.length).toEqual(0);
});

test('does not warn about server files that transitively import $app/env/private', () => {
	const { analyse_code, validate } = _create_validator();
	analyse_code('server/api.js', `import { db } from './db.js';`);
	analyse_code(
		'server/db.js',
		`import { DATABASE_URL } from '$app/env/private';\nimport { createClient } from 'database-library';\nexport const db = createClient(DATABASE_URL);`
	);
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/index.js' } },
		peerDependencies: { svelte: '^3.55.0', '@sveltejs/kit': '^2.0.0' }
	});

	expect(warnings.length).toEqual(0);
});

test('does not warn about .server. files that transitively import $app/server', () => {
	const { analyse_code, validate } = _create_validator();
	analyse_code('a.server.js', `export * from './b.js';`);
	analyse_code('b.js', `import { c } from './c.js';`);
	analyse_code('c.js', `import '$app/server';`);
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/index.js' } },
		peerDependencies: { svelte: '^3.55.0', '@sveltejs/kit': '^2.0.0' }
	});

	expect(warnings.length).toEqual(0);
});

test('warns about server files whose transitive imports do not reach a guard import', () => {
	const { analyse_code, validate } = _create_validator();
	analyse_code('server/api.js', `import { db } from './db.js';`);
	analyse_code('server/db.js', `import { createClient } from 'database-library';`);
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/index.js' } },
		peerDependencies: { svelte: '^3.55.0', '@sveltejs/kit': '^2.0.0' }
	});

	has_warnings(warnings, [
		'The following server-only files do not import `$app/server` or `$app/env/private`:\n- server/api.js\n- server/db.js\n' +
			'These files will not be blocked from being imported on the client.'
	]);
});

test('does not warn about server files that import a .ts file which imports $app/server', () => {
	const { analyse_code, validate } = _create_validator();
	analyse_code('server/api.js', `import { db } from './db.js';`);
	analyse_code('server/db.ts', `import '$app/server';\nexport const db = 1;`);
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/index.js' } },
		peerDependencies: { svelte: '^3.55.0', '@sveltejs/kit': '^2.0.0' }
	});

	expect(warnings.length).toEqual(0);
});

test('preserves unrelated output but prefers generated declarations over handwritten ones', async () => {
	const output = join(import.meta.dirname, 'fixtures', 'preserve-output', 'dist');
	fs.rmSync(output, { force: true, recursive: true });
	fs.mkdirSync(join(output, 'assets'), { recursive: true });
	fs.writeFileSync(join(output, 'assets', 'theme.css'), ':root { color: red }');
	await test_make_package('preserve-output', { preserve_output: true });
});

test('rewrites aliases in JavaScript with decorators preserved by ESNext emit', () => {
	const source = `import { tag } from '#lib/tag.js';
@tag
export class Item {}`;
	const result = resolve_aliases('/project/src/lib', 'index.js', source, {
		'#lib/': '/project/src/lib'
	});
	expect(result).toBe(source.replace('#lib/tag.js', './tag.js'));
});

test('rewrites only module specifiers, including dynamic imports and re-exports', () => {
	const aliases = { '#lib/': '/project/src/lib', '#lib': '/project/src/lib/index.js' };
	const source = `
import Button from '#lib/Button.svelte';
import '#lib/styles.css';
export { other } from './other.ts';
export * as utils from '#lib/utils.js';
export { x } from '#lib';
const lazy = import(/* comment */ \`#lib/lazy.ts\`,);
const example = "import '#lib/example.ts'";
`;
	const result = resolve_aliases('/project/src/lib', 'nested/index.js', source, aliases, true);
	expect(result).toBe(`
import Button from '../Button.svelte';
import '../styles.css';
export { other } from './other.js';
export * as utils from '../utils.js';
export { x } from '../index.js';
const lazy = import(/* comment */ \`../lazy.js\`,);
const example = "import '#lib/example.ts'";
`);
});
