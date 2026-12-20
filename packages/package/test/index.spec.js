import fs from 'node:fs';
import process from 'node:process';
import { join, resolve } from 'node:path';

import prettier from 'prettier';
import { test, expect, vi } from 'vitest';

import { build, watch } from '../src/index.js';
import { load_config } from '../src/config.js';
import { create_compiler } from '../src/typescript.js';
import { _create_validator } from '../src/validate.js';
import { resolve_imports } from '../src/utils.js';
import { walk } from '../src/filesystem.js';

const original_cwd = process.cwd();

/**
 * Format with Prettier in order to get expected and actual content aligned
 * @param {string} file
 * @param {string} content
 */
async function format(file, content) {
	if (file.endsWith('.map')) {
		return content;
	}

	if (file.endsWith('package.json')) {
		// For some reason these are ordered differently in different test environments
		const json = JSON.parse(content);
		json.exports = Object.entries(json.exports).sort(([ak], [bk]) => ak.localeCompare(bk));
		content = JSON.stringify(json);
	}
	return await prettier.format(content, {
		parser: file.endsWith('.svelte') ? 'svelte' : file.endsWith('.json') ? 'json' : 'typescript',
		plugins: ['prettier-plugin-svelte']
	});
}

/**
 * @param {string} path
 * @param {Partial<import('../src/types.js').Options>} [options]
 */
async function test_make_package(path, options) {
	const cwd = join(import.meta.dirname, 'fixtures', path);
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

	const expected_files = walk(join(cwd, 'expected')).sort();
	const actual_files = walk(output).sort();

	expect(actual_files).toEqual(expected_files);

	const extensions = ['.json', '.svelte', '.ts', 'js', '.map'];
	for (const file of expected_files) {
		const expected = fs.readFileSync(join(cwd, 'expected', file));
		const actual = fs.readFileSync(join(output, file));
		const err_msg = `Expected equal file contents for ${file} in ${path}`;

		if (extensions.some((ext) => file.endsWith(ext))) {
			const expected_content = await format(file, expected.toString('utf-8'));
			const actual_content = await format(file, actual.toString('utf-8'));
			expect(actual_content, err_msg).toBe(expected_content);
		} else {
			expect(expected.equals(actual)).toBeTruthy();
		}
	}
}

for (const dir of fs.readdirSync(join(import.meta.dirname, 'errors'))) {
	test(`package error [${dir}]`, async () => {
		const cwd = join(import.meta.dirname, 'errors', dir);
		const output = join(cwd, 'dist');

		process.chdir(cwd);
		const config = await load_config();
		process.chdir(original_cwd);

		const input = resolve(cwd, 'src/lib');

		try {
			await build({ cwd, input, output, types: true, config, preserve_output: false });
			throw new Error('Must not pass build');
		} catch (/** @type {any} */ error) {
			expect(error).toBeInstanceOf(Error);
			switch (dir) {
				case 'no-lib-folder':
					expect(error.message.replace(/\\/g, '/')).toMatch(
						'test/errors/no-lib-folder/src/lib does not exist'
					);
					break;
				// TODO: non-existent tsconfig passes without error
				// 	it detects tsconfig in packages/kit instead and creates package folder
				// 	in packages/kit/package, not sure how to handle and test this yet
				// case 'no-tsconfig':
				// 	expect(error.message).toMatch('Failed to locate tsconfig or jsconfig');
				// 	break;

				default:
					throw new Error('All error test must be handled', { cause: error });
			}
		} finally {
			fs.rmSync(output, { force: true, recursive: true });
		}
	});
}

test('create package with javascript', async () => {
	// should also preserve filename casing
	// should also correctly handle nested folders
	await test_make_package('javascript');
});

test('create package with the only jsconfig above the package root', async () => {
	await test_make_package('config-above-root/lib');
});

test('warns about legacy declaration names for assets without renaming them', async () => {
	const cwd = fs.mkdtempSync(join(import.meta.dirname, '.declarations-'));
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	try {
		fs.mkdirSync(join(cwd, 'lib'));
		fs.writeFileSync(join(cwd, 'lib/style.css'), 'p { color: blue; }');
		fs.writeFileSync(join(cwd, 'lib/style.css.d.ts'), 'export {};');
		fs.writeFileSync(join(cwd, 'lib/missing.css.d.ts'), 'export {};');
		await build({
			cwd,
			input: 'lib',
			output: 'dist',
			types: true,
			preserve_output: false,
			config: {}
		});
		expect(fs.readFileSync(join(cwd, 'dist/types/style.css.d.ts'), 'utf8')).toBe('export {};');
		expect(warn).toHaveBeenCalledWith(
			expect.stringContaining('should be named style.d.css.ts instead of style.css.d.ts')
		);
		expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('missing.css'));
	} finally {
		warn.mockRestore();
		fs.rmSync(cwd, { recursive: true, force: true });
	}
});

test('watch restores handwritten declarations and maps when an implementation is removed', async () => {
	const cwd = fs.mkdtempSync(join(import.meta.dirname, '.declarations-'));
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	let session;
	try {
		const input = join(cwd, 'lib');
		const source = join(input, 'index.ts');
		const declaration = join(input, 'index.d.ts');
		const output = join(cwd, 'dist/types/index.d.ts');
		fs.mkdirSync(input);
		fs.writeFileSync(join(cwd, 'tsconfig.json'), '{"compilerOptions":{"declarationMap":true}}');
		fs.writeFileSync(join(cwd, 'package.json'), '{"exports":{".":"./dist/src/index.js"}}');
		fs.writeFileSync(source, 'export const generated = 1;');
		fs.writeFileSync(declaration, 'export type Manual = string;');
		fs.writeFileSync(`${declaration}.map`, '{}');
		session = await watch({
			cwd,
			input,
			output: 'dist',
			types: true,
			preserve_output: false,
			config: {}
		});
		await session.ready;
		session.watcher.unwatch(input);
		expect(fs.readFileSync(output, 'utf8')).toContain('generated = 1');
		expect(fs.readFileSync(`${output}.map`, 'utf8')).toContain('index.ts');
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('Generated index.d.ts overwrites'));

		fs.writeFileSync(declaration, 'export type Manual = number;');
		session.watcher.emit('all', 'change', declaration);
		await session.settled();
		expect(fs.readFileSync(output, 'utf8')).toContain('generated = 1');

		fs.unlinkSync(source);
		session.watcher.emit('all', 'unlink', source);
		await session.settled();
		expect(fs.readFileSync(output, 'utf8')).toBe('export type Manual = number;');
		expect(fs.readFileSync(`${output}.map`, 'utf8')).toBe('{}');
	} finally {
		await session?.close();
		warn.mockRestore();
		fs.rmSync(cwd, { recursive: true, force: true });
	}
});

test('create package with typescript using esnext', async () => {
	await test_make_package('typescript-esnext');
});

test('create package with typescript using nodenext', async () => {
	await test_make_package('typescript-nodenext');
});

test('create package with .ts extension rewrites, including for aliases', async () => {
	await test_make_package('typescript-ts-extension-rewrites');
});

test('does not rewrite import.meta.glob without .ts extension rewrites', async () => {
	const source = "import './helper.ts';\nimport.meta.glob('./helper*.ts');\n";
	const compiler = create_compiler(import.meta.dirname);
	try {
		const output = await compiler.transpile_ts(
			join(import.meta.dirname, '..', 'tsconfig.json'),
			join(import.meta.dirname, 'fixtures', 'no-ts-extension-rewrites.ts'),
			source
		);

		expect(output).toContain("import './helper.ts';");
		expect(output).toContain("import.meta.glob('./helper*.ts');");
	} finally {
		await compiler.close();
	}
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

test('watches handwritten declarations and their JSON imports even with --no-types', async () => {
	const cwd = fs.mkdtempSync(join(import.meta.dirname, '.declarations-'));
	let session;
	try {
		const input = join(cwd, 'lib', 'nested');
		fs.mkdirSync(input, { recursive: true });
		fs.writeFileSync(
			join(cwd, 'package.json'),
			JSON.stringify({ exports: { '.': './out/src/nested/index.js' } })
		);
		fs.writeFileSync(join(input, 'index.js'), 'export const value = 1;');
		fs.writeFileSync(join(input, 'index.js.map'), '{}');
		fs.writeFileSync(join(input, 'data.json'), '{}');
		fs.writeFileSync(join(input, 'index.d.ts'), "export type Data = typeof import('./data.json');");
		fs.writeFileSync(join(input, 'index.d.ts.map'), '{}');
		fs.writeFileSync(join(input, 'style.css'), 'body {}');
		fs.writeFileSync(join(input, 'style.d.css.ts'), 'export {};');
		session = await watch({
			cwd,
			input: 'lib',
			output: 'out',
			types: false,
			config: {},
			preserve_output: false
		});
		await session.ready;
		session.watcher.unwatch(join(cwd, 'lib'));
		const read = () => fs.readFileSync(join(cwd, 'out/types/nested/index.d.ts'), 'utf8');
		expect(read()).toContain("import('../../src/nested/data.json')");
		expect(walk(join(cwd, 'out')).sort()).toEqual([
			'src/nested/data.json',
			'src/nested/index.js',
			'src/nested/index.js.map',
			'src/nested/style.css',
			'types/nested/index.d.ts',
			'types/nested/index.d.ts.map',
			'types/nested/style.d.css.ts'
		]);

		const override = join(input, 'data.d.json.ts');
		fs.writeFileSync(override, 'export {};');
		session.watcher.emit('all', 'add', override);
		await session.settled();
		expect(read()).toContain("import('./data.json')");

		fs.unlinkSync(override);
		session.watcher.emit('all', 'unlink', override);
		await session.settled();
		expect(read()).toContain("import('../../src/nested/data.json')");
	} finally {
		await session?.close();
		fs.rmSync(cwd, { recursive: true, force: true });
	}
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

test('create package with preserved output', async () => {
	const output = join(import.meta.dirname, 'fixtures', 'preserve-output', 'dist');
	fs.rmSync(output, { force: true, recursive: true });
	fs.mkdirSync(join(output, 'assets'), { recursive: true });
	fs.writeFileSync(join(output, 'assets', 'theme.css'), ':root { color: red }');
	await test_make_package('preserve-output', { preserve_output: true });
});

// chokidar doesn't fire events in github actions :shrug:
if (!process.env.CI) {
	test('watches for changes', async () => {
		const cwd = join(import.meta.dirname, 'watch');

		process.chdir(cwd);
		const config = await load_config();
		process.chdir(original_cwd);

		const { close, ready, settled } = await watch({
			cwd,
			input: 'src/lib',
			output: 'package',
			preserve_output: false,
			types: true,
			config: { ...config, extensions: ['.svelte', '.svx'] }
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

			// processes custom extensions, including nested directory renames
			fs.mkdirSync(join(cwd, 'src/lib/nested'));
			write('src/lib/nested/Custom.svx', '<p>custom extension</p>');
			await settled();
			expect(read('package/src/nested/Custom.svelte')).toBe('<p>custom extension</p>');

			fs.renameSync(join(cwd, 'src/lib/nested'), join(cwd, 'src/lib/renamed'));
			await settled();
			expect(fs.existsSync(join(cwd, 'package/src/nested'))).toBe(false);
			expect(read('package/src/renamed/Custom.svelte')).toBe('<p>custom extension</p>');

			remove('src/lib/renamed/Custom.svx');
			await settled();
			expect(fs.existsSync(join(cwd, 'package/src/renamed'))).toBe(false);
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
	const { analyse_code, validate } = _create_validator({
		config: {},
		cwd: '',
		input: '',
		output: '',
		preserve_output: false,
		types: true
	});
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
	const { analyse_code, validate } = _create_validator({
		config: {},
		cwd: '',
		input: '',
		output: '',
		preserve_output: false,
		types: true
	});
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
	const { analyse_code, validate } = _create_validator({
		config: {},
		cwd: '',
		input: '',
		output: '',
		preserve_output: false,
		types: true
	});
	analyse_code('src/lib/C.svelte', '');
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/C.svelte' } },
		peerDependencies: { svelte: '^3.55.0' }
	});

	expect(warnings.length).toEqual(0);
});

test('validates package (all ok 2)', () => {
	const { analyse_code, validate } = _create_validator({
		config: {},
		cwd: '',
		input: '',
		output: '',
		preserve_output: false,
		types: true
	});
	analyse_code('src/lib/C.svelte', '');
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/C.svelte' } },
		peerDependencies: { svelte: '^3.55.0' },
		svelte: './dist/src/C.svelte'
	});

	expect(warnings.length).toEqual(0);
});

test('warns about .server. files that do not import $app/server', () => {
	const { analyse_code, validate } = _create_validator({
		config: {},
		cwd: '',
		input: '',
		output: '',
		preserve_output: false,
		types: true
	});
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
	const { analyse_code, validate } = _create_validator({
		config: {},
		cwd: '',
		input: '',
		output: '',
		preserve_output: false,
		types: true
	});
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
	const { analyse_code, validate } = _create_validator({
		config: {},
		cwd: '',
		input: '',
		output: '',
		preserve_output: false,
		types: true
	});
	analyse_code('utils.server.js', `import '$app/server';`);
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/index.js' } },
		peerDependencies: { svelte: '^3.55.0', '@sveltejs/kit': '^2.0.0' }
	});

	expect(warnings.length).toEqual(0);
});

test('does not warn about server files that import $app/env/private', () => {
	const { analyse_code, validate } = _create_validator({
		config: {},
		cwd: '',
		input: '',
		output: '',
		preserve_output: false,
		types: true
	});
	analyse_code('server/db.js', `import { env } from '$app/env/private';`);
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/index.js' } },
		peerDependencies: { svelte: '^3.55.0', '@sveltejs/kit': '^2.0.0' }
	});

	expect(warnings.length).toEqual(0);
});

test('does not warn about server files when there are none', () => {
	const { validate } = _create_validator({
		config: {},
		cwd: '',
		input: '',
		output: '',
		preserve_output: false,
		types: true
	});
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/index.js' } },
		peerDependencies: { svelte: '^3.55.0' }
	});

	expect(warnings.length).toEqual(0);
});

test('does not warn about server files that transitively import $app/env/private', () => {
	const { analyse_code, validate } = _create_validator({
		config: {},
		cwd: '',
		input: '',
		output: '',
		preserve_output: false,
		types: true
	});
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
	const { analyse_code, validate } = _create_validator({
		config: {},
		cwd: '',
		input: '',
		output: '',
		preserve_output: false,
		types: true
	});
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
	const { analyse_code, validate } = _create_validator({
		config: {},
		cwd: '',
		input: '',
		output: '',
		preserve_output: false,
		types: true
	});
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

test.each([
	['.js', '.ts', `import '$app/server';\nexport const db = 1;`],
	['.svelte', '.svx', `<script module>import '$app/server'; export const db = 1;</script>`]
])('follows rewritten %s imports to %s sources that import $app/server', (dest, source, code) => {
	const { analyse_code, validate } = _create_validator({
		config: { extensions: ['.svelte', '.svx'] },
		cwd: '',
		input: '',
		output: '',
		preserve_output: false,
		types: true
	});
	analyse_code('server/api.js', `import { db } from './db${dest}';`);
	analyse_code(`server/db${source}`, code);
	const warnings = validate({
		exports: { '.': { svelte: './dist/src/index.js' } },
		peerDependencies: { svelte: '^3.55.0', '@sveltejs/kit': '^2.0.0' }
	});

	expect(warnings.length).toEqual(0);
});

test('resolves aliases correctly', () => {
	const input = '/project/src/lib';
	const file = 'components/Button.svelte';
	const alias = { $lib: '/project/src/lib/components', '@/': '/project/src/' };

	// Test all static import variants
	const source = `
// Static imports
import Button from '$lib/Button.svelte';
import { named } from '$lib/utils.js';
import { named1, named2 } from '$lib/utils.js';
import defaultExport, { named } from '$lib/utils.js';
import * as All from '$lib/utils.js';
import { foo } from '@/foo.js';

// Import types
import type { TypedInterface } from '$lib/types.js';
import type DefaultType from '$lib/types.js';
import type DefaultType, { TypedInterface } from '$lib/types.js';
import { type TypedInterface } from '$lib/types.js';
import defaultExport, { type TypedInterface } from '$lib/types.js';

// Export re-exports
export { reexported } from '$lib/utils.js';
export { reexported1, reexported2 } from '$lib/utils.js';
export * from '$lib/utils.js';
export * as NamedExport from '$lib/utils.js';
export type { TypeExport } from '$lib/types.js';

// Side-effect imports
import '$lib/styles.css';
import '$lib/polyfill.js';

// Dynamic imports
const dynamicImport = import('$lib/dynamic.js');
const dynamicWithAwait = await import('$lib/async.js');
const dynamicInFunction = () => import('$lib/function.js');

// False positives that should NOT be replaced
const notAnImport = "This string contains $lib/fake.js but is not an import";
const inString = 'The path $lib/fake.js should not be changed';
const invalidSyntax = 'import $lib/invalid without quotes';
const partialMatch = '$library/notmatching.js';
import * as AllWithDefault, { named } from '$lib/utils.js';

// Edge cases with whitespace and formatting
import  Button2  from  '$lib/Button2.svelte';
import{named3}from'$lib/utils2.js';
import(  '$lib/dynamic2.js'  );
`;

	const expectedResolved = `
// Static imports
import Button from './Button.svelte';
import { named } from './utils.js';
import { named1, named2 } from './utils.js';
import defaultExport, { named } from './utils.js';
import * as All from './utils.js';
import { foo } from '../../foo.js';

// Import types
import type { TypedInterface } from './types.js';
import type DefaultType from './types.js';
import type DefaultType, { TypedInterface } from './types.js';
import { type TypedInterface } from './types.js';
import defaultExport, { type TypedInterface } from './types.js';

// Export re-exports
export { reexported } from './utils.js';
export { reexported1, reexported2 } from './utils.js';
export * from './utils.js';
export * as NamedExport from './utils.js';
export type { TypeExport } from './types.js';

// Side-effect imports
import './styles.css';
import './polyfill.js';

// Dynamic imports
const dynamicImport = import('./dynamic.js');
const dynamicWithAwait = await import('./async.js');
const dynamicInFunction = () => import('./function.js');

// False positives that should NOT be replaced
const notAnImport = "This string contains $lib/fake.js but is not an import";
const inString = 'The path $lib/fake.js should not be changed';
const invalidSyntax = 'import $lib/invalid without quotes';
const partialMatch = '$library/notmatching.js';
import * as AllWithDefault, { named } from '$lib/utils.js';

// Edge cases with whitespace and formatting
import  Button2  from  './Button2.svelte';
import{named3}from'./utils2.js';
import(  './dynamic2.js'  );
`;

	const resolved = resolve_imports(input, file, source, alias);
	expect(resolved.trim()).toBe(expectedResolved.trim());
});
