import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { createRequire, SourceMap } from 'node:module';
import { spawnSync } from 'node:child_process';
import { afterAll, expect, test } from 'vitest';
import { walk } from '../src/filesystem.js';
import { write } from '../src/utils.js';

const require = createRequire(import.meta.url);
const tsc = path.join(path.dirname(require.resolve('typescript/package.json')), 'bin/tsc');
const root = fs.mkdtempSync(path.join(import.meta.dirname, '.typescript-'));

afterAll(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

const tsconfig = JSON.stringify({
	compilerOptions: {
		target: 'ESNext',
		module: 'ESNext',
		moduleResolution: 'bundler',
		strict: true,
		noEmit: true,
		allowJs: true,
		checkJs: true,
		types: ['svelte'],
		paths: { '$lib/*': ['./src/lib/*'] }
	},
	include: ['src/**/*']
});

/** @param {Record<string, string>} files */
function project(files) {
	const cwd = fs.mkdtempSync(path.join(root, 'project-'));
	const defaults = {
		'package.json': JSON.stringify({
			name: 'typescript-test',
			private: true,
			type: 'module',
			imports: { '#lib/*': './src/lib/*' },
			exports: { '.': { types: './dist/types/index.d.ts', default: './dist/src/index.js' } },
			peerDependencies: { svelte: '^5.0.0' }
		}),
		'tsconfig.json': tsconfig
	};
	for (const [name, contents] of Object.entries({ ...defaults, ...files })) {
		write(path.join(cwd, name), contents);
	}
	return cwd;
}

/**
 * @param {string} cwd
 * @param {string} [config]
 * @param {'build' | 'emit' | 'build-twice' | 'watch-lifecycle' | 'watch-unlink' | 'watch-pending' | 'watch-inflight' | 'compiler-concurrent'} [action]
 */
function build(cwd, config, action = 'build') {
	const worker = path.join(import.meta.dirname, 'typescript-worker.js');
	const result = spawnSync(process.execPath, [worker, action, config ?? ''], {
		cwd,
		env: { ...process.env, NODE_PATH: '', SVELTE_CONTENT_MAPPER_TYPESCRIPT: undefined },
		encoding: 'utf8',
		// A leaked compiler or watcher must fail the test instead of hanging the suite.
		timeout: 30_000
	});
	if (result.error) throw result.error;
	return result;
}

/** @param {ReturnType<typeof build>} result */
function expect_success(result) {
	expect(result.status, result.stdout + result.stderr).toBe(0);
}

/**
 * @typedef {{
 *   stage: string;
 *   instances: number;
 *   closed: number;
 *   outputs: Record<string, string>;
 * }} LifecycleReport
 */

/**
 * @param {ReturnType<typeof build>} result
 * @returns {LifecycleReport[]}
 */
function lifecycle_reports(result) {
	return result.stdout
		.split('\n')
		.filter((line) => line.startsWith('COMPILER_LIFECYCLE='))
		.map((line) => JSON.parse(line.slice('COMPILER_LIFECYCLE='.length)));
}

/**
 * @param {LifecycleReport} report
 * @param {number} [count]
 */
function expect_closed(report, count = 1) {
	expect(report.instances).toBe(count);
	expect(report.closed).toBe(count);
}

/**
 * @param {string} cwd
 * @param {string} source
 */
function check_consumer(cwd, source) {
	write(path.join(cwd, 'consumer.ts'), source);
	write(
		path.join(cwd, 'consumer.json'),
		JSON.stringify({
			compilerOptions: {
				target: 'ESNext',
				module: 'ESNext',
				moduleResolution: 'bundler',
				strict: true,
				skipLibCheck: false,
				noEmit: true,
				allowArbitraryExtensions: true,
				types: []
			},
			files: ['consumer.ts']
		})
	);
	const args = [tsc, '-p', 'consumer.json', '--pretty', 'false'];
	expect_success(spawnSync(process.execPath, args, { cwd, encoding: 'utf8' }));
}

/**
 * @param {string} text
 * @param {string} pattern A unique substring with the checked position marked by `|`.
 * @returns {{ line: number, column: number }}
 */
function marked_position(text, pattern) {
	const marker = pattern.indexOf('|');
	expect(marker).toBeGreaterThanOrEqual(0);
	const needle = pattern.replace('|', '');
	const offset = text.indexOf(needle);
	expect(offset, `${JSON.stringify(needle)} in ${text}`).toBeGreaterThanOrEqual(0);
	expect(text.indexOf(needle, offset + 1)).toBe(-1);
	const lines = text.slice(0, offset + marker).split(/\r\n|\r|\n/);
	return { line: lines.length - 1, column: lines[lines.length - 1].length };
}

/**
 * Require a segment at the exact authored token, not a preceding segment on the same line.
 * @param {string} cwd
 * @param {string} declaration
 * @param {string} original
 * @param {Array<[string, string]>} positions Generated and original marked substrings.
 * @returns {void}
 */
function expect_declaration_map(cwd, declaration, original, positions) {
	const filename = path.join(cwd, 'dist/types', declaration);
	const text = fs.readFileSync(filename, 'utf8');
	const map = JSON.parse(fs.readFileSync(filename + '.map', 'utf8'));
	const source = path.join(cwd, 'src/lib', original);
	const original_text = fs.readFileSync(source, 'utf8');
	const mappings = new SourceMap(map);
	const source_root = path.resolve(path.dirname(filename), map.sourceRoot ?? '');
	expect(map.file).toBe(declaration);
	expect(text.trimEnd().split('\n').at(-1)).toBe(`//# sourceMappingURL=${declaration}.map`);
	for (const [generated_pattern, original_pattern] of positions) {
		const generated = marked_position(text, generated_pattern);
		const authored = marked_position(original_text, original_pattern);
		const entry = mappings.findEntry(generated.line, generated.column);
		expect(entry, generated_pattern).toMatchObject({
			generatedLine: generated.line,
			generatedColumn: generated.column,
			originalSource: path.relative(source_root, source).replaceAll('\\', '/'),
			originalLine: authored.line,
			originalColumn: authored.column
		});
	}
}

function compiler_project() {
	/** @type {Record<string, string>} */
	const files = {
		'src/lib/value.ts': 'export const value = 1;\n',
		'src/lib/index.ts': `export { value } from './value.js';
export const read = (value?: { answer?: number }) => value?.answer ?? 0;
`,
		'src/lib/Widget.svelte': '<script lang="ts">export let name: string;</script>\n<p>{name}</p>\n'
	};
	for (let index = 0; index < 8; index += 1) {
		files[`src/lib/part${index}.ts`] =
			`export function part${index}(value: number): number { return value + ${index}; }\n`;
	}
	return project(files);
}

test('uses one compiler per build across declarations and many files', () => {
	const cwd = compiler_project();
	const result = build(cwd, undefined, 'build-twice');
	expect_success(result);
	const [first, finished] = lifecycle_reports(result);
	expect_closed(first);
	expect(first.outputs['types/value.d.ts']).toMatch(/value\s*=\s*1/);
	expect_closed(finished, 2);
	expect(finished.outputs['types/value.d.ts']).toMatch(/value\s*=\s*['"]updated['"]/);
	expect(finished.outputs['src/value.js']).toMatch(/value\s*=\s*['"]updated['"]/);
	expect(fs.readFileSync(path.join(cwd, 'dist/src/part7.js'), 'utf8')).toContain(
		'return value + 7'
	);
});

test('shares one lazy compiler across concurrent config, transpile and emit calls', () => {
	const cwd = compiler_project();
	const result = build(cwd, undefined, 'compiler-concurrent');
	expect_success(result);
	const [created, finished] = lifecycle_reports(result);
	expect_closed(created, 0);
	expect_closed(finished);
	expect(fs.existsSync(path.join(cwd, 'dist/types/index.d.ts'))).toBe(true);
});

test.each(['build', 'watch'])(
	'closes the compiler bridge when %s fails during declaration emission',
	(kind) => {
		const cwd = project({
			'src/lib/Broken.svelte':
				'<script module lang="ts">export const Bad = class { private value = 1; };</script>\n'
		});
		const result = build(cwd, undefined, kind === 'build' ? 'build' : 'watch-lifecycle');
		expect(result.status).not.toBe(0);
		expect(result.stdout + result.stderr).toMatch(/TS4094/);
		const [finished] = lifecycle_reports(result);
		expect_closed(finished);
		expect(fs.existsSync(path.join(cwd, 'dist'))).toBe(false);
	}
);

test('reuses a watch session through file, config and failed updates until session.close', () => {
	const config = JSON.parse(tsconfig);
	delete config.compilerOptions.paths;
	config.include = ['./**/*'];
	const cwd = project({
		'src/lib/tsconfig.json': JSON.stringify(config),
		'src/lib/value.ts': 'export const value = 1;\n',
		'src/lib/index.ts': `export { value } from './value.js';
export const read = (value?: { answer?: number }) => value?.answer ?? 0;
`
	});
	const result = build(cwd, 'src/lib/tsconfig.json', 'watch-lifecycle');
	expect_success(result);
	expect(result.stdout + result.stderr).toMatch(/TS1109/);
	const [initial, updated, failed, recovered, configured, finished] = lifecycle_reports(result);
	for (const report of [initial, updated, failed, recovered, configured]) {
		expect(report).toMatchObject({ instances: 1, closed: 0 });
	}
	expect(initial.outputs['src/index.js']).toContain('?.');
	expect(updated.outputs['types/value.d.ts']).toMatch(/value\s*=\s*['"]watch-updated['"]/);
	expect(failed.outputs['types/value.d.ts']).toBe(updated.outputs['types/value.d.ts']);
	expect(recovered.outputs['types/value.d.ts']).toMatch(/value\s*=\s*['"]watch-recovered['"]/);
	expect(configured.outputs['src/index.js']).not.toContain('?.');
	expect(configured.outputs['src/index.js']).toContain('after_config');
	expect(configured.outputs['types/value.d.ts']).toBe(recovered.outputs['types/value.d.ts']);
	expect_closed(finished);
});

test('removes runtime files, declarations and maps together in watch mode', () => {
	const config = JSON.parse(tsconfig);
	config.compilerOptions.declarationMap = true;
	const cwd = project({
		'tsconfig.json': JSON.stringify(config),
		'src/lib/index.ts': 'export const keep = true;',
		'src/lib/value.ts': 'export const value = 1;'
	});
	const result = build(cwd, undefined, 'watch-unlink');
	expect_success(result);
	const [initial, finished] = lifecycle_reports(result);
	expect(initial.outputs['src/value.js']).toBeDefined();
	expect(initial.outputs['types/value.d.ts']).toBeDefined();
	expect(initial.outputs['types/value.d.ts.map']).toBeDefined();
	expect(walk(path.join(cwd, 'dist')).sort()).toEqual([
		'src/index.js',
		'types/index.d.ts',
		'types/index.d.ts.map'
	]);
	expect_closed(finished);
});

test.each(/** @type {const} */ (['watch-pending', 'watch-inflight']))(
	'cancels pending changes but finishes running batches on close (%s)',
	(action) => {
		const cwd = project({
			'src/lib/value.ts': 'export const value = 1;\n',
			'src/lib/index.ts': "export { value } from './value.js';\n"
		});
		const result = build(cwd, undefined, action);
		expect_success(result);
		const reports = lifecycle_reports(result);
		const initial = reports[0];
		const finished = reports[reports.length - 1];
		expect(initial).toMatchObject({ instances: 1, closed: 0 });
		expect_closed(finished);
		if (action === 'watch-pending') {
			expect(finished.outputs).toEqual(initial.outputs);
		} else {
			expect(reports[1]).toMatchObject({ stage: 'watch-closing', instances: 1, closed: 0 });
			expect(finished.outputs['src/value.js']).toMatch(/value\s*=\s*['"]shutdown-updated['"]/);
			expect(finished.outputs['types/value.d.ts']).toMatch(/value\s*=\s*['"]shutdown-updated['"]/);
		}
	}
);

test('builds and consumes declarations using the installed TypeScript runtime', () => {
	const handwritten = 'export interface Handwritten { retained: true }\n';
	const cwd = project({
		'src/lib/Legacy.svelte': `<script lang="ts">
	export let name: string;
	export let count = 0;
	export function greet(prefix: string): string { return prefix + name; }
</script>
<button on:click>{name}: {count}</button>
<slot value={count} />
`,
		'src/lib/JavaScript.svelte': `<script>
	/** @type {string} */
	export let title;
	export let optional = 1;
</script>
<h1>{title}: {optional}</h1>
`,
		'src/lib/Runes.svelte': `<script lang="ts">
	let { label, value = $bindable(0) }: { label: string; value?: number } = $props();
	export function reset(): void { value = 0; }
</script>
<p>{label}: {value}</p>
`,
		'src/lib/Generic.svelte': `<script lang="ts" generics="T extends { id: string }">
	let { items }: { items: T[] } = $props();
</script>
{#each items as item}<p>{item.id}</p>{/each}
`,
		'src/lib/NoScript.svelte': '<p>Hello</p>\n',
		'src/lib/types.ts': 'export interface Value { value: number }\n',
		'src/lib/utility.ts': `import type { Value } from '#lib/types.js';
export function twice(value: Value): number { return value.value * 2; }
`,
		'src/lib/alias.ts': `export { twice } from '$lib/utility.js';
export type { Value } from '#lib/types.js';
`,
		'src/lib/index.ts': `export { default as Legacy } from './Legacy.svelte';
export { default as JavaScript } from './JavaScript.svelte';
export { default as Runes } from './Runes.svelte';
export { default as Generic } from './Generic.svelte';
export { default as NoScript } from './NoScript.svelte';
export * from '$lib/alias.js';
export type { Handwritten } from './handwritten.js';
`,
		'src/lib/handwritten.d.ts': handwritten,
		// The application's source is intentionally not valid TypeScript.
		'src/app.ts': 'export const outside_the_library = ;\n'
	});

	expect_success(build(cwd));
	const read = (/** @type {string} */ name) =>
		fs.readFileSync(path.join(cwd, 'dist', name), 'utf8');
	expect(fs.readFileSync(path.join(cwd, 'tsconfig.json'), 'utf8')).toBe(tsconfig);
	for (const name of ['Legacy', 'JavaScript', 'Runes', 'Generic', 'NoScript']) {
		expect(fs.existsSync(path.join(cwd, 'dist/types', `${name}.d.svelte.ts`))).toBe(true);
		expect(fs.existsSync(path.join(cwd, 'dist/types', `${name}.svelte.d.ts`))).toBe(false);
	}
	expect(read('src/utility.js')).not.toMatch(/value:\s*Value|:\s*number/);
	expect(read('src/index.js')).toContain('./alias.js');
	expect(read('types/index.d.ts')).toContain('./alias.js');
	expect(read('types/alias.d.ts')).toContain('./utility.js');
	expect(read('types/alias.d.ts')).toContain('./types.js');
	expect(read('types/utility.d.ts')).toContain('./types.js');
	for (const name of ['index.d.ts', 'alias.d.ts', 'utility.d.ts']) {
		expect(read(`types/${name}`)).not.toMatch(/\$lib|#lib/);
	}
	expect(read('types/handwritten.d.ts')).toBe(handwritten);
	expect(fs.existsSync(path.join(cwd, 'dist/types', 'app.d.ts'))).toBe(false);

	// Only the published declarations are inputs. There are no content mappers or shim roots.
	check_consumer(
		cwd,
		`import { Legacy, JavaScript, Runes, Generic, NoScript, twice, type Handwritten } from 'typescript-test';
import type { ComponentProps } from 'svelte';
const legacy: ComponentProps<typeof Legacy> = { name: 'ok', count: 1 };
// @ts-expect-error required legacy prop
const missing: ComponentProps<typeof Legacy> = {};
// @ts-expect-error legacy prop type
const wrong: ComponentProps<typeof Legacy> = { name: 1 };
const instance = new Legacy({ target: document.body, props: { name: 'ok' } });
const greeting: string = instance.greet('hi');
// @ts-expect-error exported method argument
instance.greet(123);
const slot: number = instance.$$slot_def.default.value;
const js: ComponentProps<typeof JavaScript> = { title: 'ok' };
// @ts-expect-error JS prop is required
const missingJs: ComponentProps<typeof JavaScript> = {};
// @ts-expect-error JSDoc prop type is retained
const wrongJs: ComponentProps<typeof JavaScript> = { title: 123 };
const runes: ComponentProps<typeof Runes> = { label: 'ok', value: 1 };
// @ts-expect-error runes prop type
const wrongRunes: ComponentProps<typeof Runes> = { label: 1 };
const generic: ComponentProps<typeof Generic<{ id: string; extra: number }>> = { items: [{ id: 'ok', extra: 1 }] };
// @ts-expect-error generic constraint
const wrongGeneric: ComponentProps<typeof Generic> = { items: [{ extra: 1 }] };
const noScript: ComponentProps<typeof NoScript> = {};
// @ts-expect-error scriptless component has no props
const wrongNoScript: ComponentProps<typeof NoScript> = { unknown: true };
const number: number = twice({ value: 1 });
// @ts-expect-error ordinary TS declarations retain argument types
twice({ value: 'wrong' });
const hand: Handwritten = { retained: true };
`
	);
});

test.each(['closest', 'explicit'])(
	'loads %s configs with JSONC extends without modifying them',
	(kind) => {
		const base = `{
	// The emitter must preserve this file and override noEmit only in memory.
	"compilerOptions": { "target": "ES2018", "module": "ESNext", "moduleResolution": "bundler", "noEmit": true, },
}`;
		const chosen = JSON.stringify({ extends: '../tsconfig.base.json', include: ['lib/**/*'] });
		const cwd = project({
			'tsconfig.json': '{ "compilerOptions": { "target": "not-a-target" } }',
			'tsconfig.base.json': base,
			'src/tsconfig.json':
				kind === 'closest' ? chosen : '{ "compilerOptions": { "target": "not-a-target" } }',
			'configs/tsconfig.build.json': JSON.stringify({
				extends: '../tsconfig.base.json',
				include: ['../src/lib/**/*']
			}),
			'src/lib/index.ts':
				'export const read = (value?: { answer?: number }) => value?.answer ?? 0;\n'
		});
		const config = kind === 'explicit' ? 'configs/tsconfig.build.json' : undefined;
		expect_success(build(cwd, config));
		expect(fs.readFileSync(path.join(cwd, 'tsconfig.base.json'), 'utf8')).toBe(base);
		expect(fs.readFileSync(path.join(cwd, 'dist/src/index.js'), 'utf8')).not.toContain('?.');
		expect(fs.existsSync(path.join(cwd, 'dist/types/index.d.ts'))).toBe(true);
	}
);

test.each(['Node18', 'Node20'])('uses TypeScript’s default module resolution for %s', (module) => {
	const cwd = project({
		'tsconfig.json': JSON.stringify({ compilerOptions: { module } }),
		'src/lib/index.ts': 'export const answer = 42;'
	});
	expect_success(build(cwd));
	expect(fs.readFileSync(path.join(cwd, 'dist/types/index.d.ts'), 'utf8')).toContain('answer = 42');
});

test('prefers a nearby jsconfig over an ancestor tsconfig for both emit and transpilation', () => {
	const cwd = project({
		'tsconfig.json': '{ "compilerOptions": { "target": "not-a-target" } }',
		'src/jsconfig.json': '{ "compilerOptions": { "target": "ES2018", "declarationMap": true } }',
		'src/lib/index.ts': 'export const get = (obj?: { n: number }) => obj?.n;',
		'src/lib/Widget.svelte': '<p>hello</p>'
	});
	expect_success(build(cwd));
	expect(fs.readFileSync(path.join(cwd, 'dist/src/index.js'), 'utf8')).not.toContain('?.');
	expect(fs.existsSync(path.join(cwd, 'dist/types/Widget.d.svelte.ts.map'))).toBe(true);
});

test('keeps an input-local project’s files and inherited includes when adding the shims', () => {
	const cwd = project({
		'src/lib/tsconfig.json': JSON.stringify({
			extends: '../base.json',
			files: ['../ambient.d.ts']
		}),
		'src/base.json': JSON.stringify({ include: ['lib/index.ts', 'lib/Button.svelte', 'app.ts'] }),
		'src/app.ts': 'export const app = 1;',
		'src/ambient.d.ts': 'declare const BUILD_TAG: string;',
		'src/lib/index.ts': 'export const tag = BUILD_TAG;',
		'src/lib/Button.svelte': '<script lang="ts">export let label: string;</script>',
		'src/lib/fixture.ts': 'export const fixture = 1;'
	});
	expect_success(build(cwd));
	const types = path.join(cwd, 'dist/types');
	expect(fs.readFileSync(path.join(types, 'index.d.ts'), 'utf8')).toContain('tag: string');
	expect(walk(types).sort()).toEqual(['Button.d.svelte.ts', 'index.d.ts']);
});

test('suggests the new locations of exports from a flat output directory', () => {
	const cwd = project({
		'package.json': JSON.stringify({
			name: 'library',
			type: 'module',
			peerDependencies: { svelte: '*' },
			exports: {
				'.': { types: './dist/index.d.ts', default: './dist/index.js' },
				'./Widget.svelte': { types: './dist/Widget.svelte.d.ts', svelte: './dist/Widget.svelte' },
				'./*.js': { types: './dist/*.d.ts', default: './dist/*.js' },
				'./*.svelte': { types: './dist/types/*.d.svelte.ts', svelte: './dist/*.svelte' },
				// Node requires non-empty captures, so this doesn't hide Other.svelte.
				'./Other*.svelte': null,
				'./nested/*.svelte': {
					types: './dist/nested/*.svelte.d.ts',
					svelte: './dist/nested/*.svelte'
				},
				'./types-only/*': { types: './dist/types/nested/*.svelte.d.ts' }
			}
		}),
		'src/lib/index.ts': "export { default as Widget } from './Widget.svelte';",
		'src/lib/Widget.svelte': '<p>Widget</p>',
		'src/lib/Widget.svelte.ts': 'export const state = 1;',
		'src/lib/Other.svelte': '<p>Other</p>',
		'src/lib/nested/Other.svelte': '<p>Other</p>',
		'src/lib/nested/state.svelte.ts': 'export const state = 2;'
	});
	const result = build(cwd);
	expect(result.status).not.toBe(0);
	expect(result.stderr).toContain('./dist/index.d.ts -> ./dist/types/index.d.ts');
	expect(result.stderr).toContain('./dist/index.js -> ./dist/src/index.js');
	expect(result.stderr).toContain('./dist/*.js -> ./dist/src/*.js');
	expect(result.stderr).toContain('./dist/*.d.ts -> ./dist/types/*.d.ts');
	expect(result.stderr).toContain('./dist/*.svelte -> ./dist/src/*.svelte');
	expect(result.stderr).toContain('./dist/Widget.svelte.d.ts -> ./dist/types/Widget.d.svelte.ts');
	expect(result.stderr).not.toContain('-> ./dist/types/Widget.svelte.d.ts');
	expect(result.stderr).toContain('./dist/Widget.svelte -> ./dist/src/Widget.svelte');
	expect(result.stderr).toContain('./dist/nested/*.svelte -> ./dist/src/nested/*.svelte');
	expect(result.stderr).toContain(
		'./dist/nested/*.svelte.d.ts -> ./dist/types/nested/*.d.svelte.ts'
	);
	expect(result.stderr).toContain(
		'./dist/types/nested/*.svelte.d.ts -> ./dist/types/nested/*.d.svelte.ts'
	);
});

test('leaves wildcard exports that already match packaged files alone', () => {
	const cwd = project({
		'package.json': JSON.stringify({ exports: { './dist/*': './dist/*' } }),
		'src/lib/index.js': 'export const value = 42;'
	});
	const result = build(cwd);
	expect_success(result);
	expect(result.stdout + result.stderr).not.toContain('./dist/*');
});

test('reports mismatched component exports only after writing the package', () => {
	const manifest = {
		name: 'library',
		type: 'module',
		peerDependencies: { svelte: '*' },
		exports: {
			'./Widget.svelte': {
				types: './dist/types/Widget.svelte.d.ts',
				svelte: './dist/src/Widget.svelte'
			},
			'./nested/*.svelte': {
				types: './dist/types/nested/*.svelte.d.ts',
				svelte: './dist/src/nested/*.svelte'
			}
		}
	};
	const cwd = project({
		'package.json': JSON.stringify(manifest),
		'src/lib/Widget.svelte': '<script lang="ts">export let name: string;</script>',
		'src/lib/nested/Other.svelte': '<p>other</p>',
		'src/lib/index.ts': 'export const answer = 42;'
	});
	const result = build(cwd);
	expect(result.status).not.toBe(0);
	expect(result.stderr).toContain(
		'./dist/types/Widget.svelte.d.ts -> ./dist/types/Widget.d.svelte.ts'
	);
	expect(result.stderr).toContain(
		'./dist/types/nested/*.svelte.d.ts -> ./dist/types/nested/*.d.svelte.ts'
	);
	for (const file of [
		'src/index.js',
		'types/index.d.ts',
		'src/Widget.svelte',
		'types/Widget.d.svelte.ts',
		'types/nested/Other.d.svelte.ts'
	]) {
		expect(fs.existsSync(path.join(cwd, 'dist', file))).toBe(true);
	}
	manifest.exports['./Widget.svelte'].types = './dist/types/Widget.d.svelte.ts';
	manifest.exports['./nested/*.svelte'].types = './dist/types/nested/*.d.svelte.ts';
	write(path.join(cwd, 'package.json'), JSON.stringify(manifest));
	expect_success(build(cwd));
	check_consumer(
		cwd,
		`import Widget from 'library/Widget.svelte';
import type { ComponentProps } from 'svelte';
const props: ComponentProps<typeof Widget> = { name: 'ok' };
// @ts-expect-error name is required
const missing: ComponentProps<typeof Widget> = {};`
	);
});

test.each(['Button', '*'])(
	"rejects a component export that points to its sibling module's types (%s.svelte)",
	(name) => {
		const component = {
			types: `./dist/types/${name}.svelte.d.ts`,
			svelte: `./dist/src/${name}.svelte`
		};
		const manifest = {
			name: 'library',
			type: 'module',
			peerDependencies: { svelte: '*' },
			exports: {
				[`./${name}.svelte`]: component,
				[`./${name}.svelte.js`]: { types: component.types, default: `${component.svelte}.js` }
			}
		};
		const cwd = project({
			'package.json': JSON.stringify(manifest),
			'src/lib/Button.svelte': '<script module lang="ts">export const marker = "ok";</script>',
			'src/lib/Button.svelte.ts': 'export const state = 1;'
		});
		const result = build(cwd);
		const expected = `./dist/types/${name}.d.svelte.ts`;
		expect(result.status).not.toBe(0);
		expect(result.stderr).toContain(`${component.types} -> ${expected}`);

		component.types = expected;
		write(path.join(cwd, 'package.json'), JSON.stringify(manifest));
		expect_success(build(cwd));
		check_consumer(
			cwd,
			`import { marker } from 'library/Button.svelte';
import { state } from 'library/Button.svelte.js';`
		);
	}
);

test('ignores wildcard matches governed by more specific exports', () => {
	const cwd = project({
		'package.json': JSON.stringify({
			exports: {
				'./*.svelte': { types: './dist/types/*.svelte.d.ts', svelte: './dist/src/*.svelte' },
				'./Button.svelte': {
					types: './dist/types/Button.d.svelte.ts',
					svelte: './dist/src/Button.svelte'
				},
				'./private/*': null
			}
		}),
		'src/lib/Button.svelte': '<p>Button</p>',
		'src/lib/Button.svelte.ts': 'export const state = 1;',
		'src/lib/private/Icon.svelte': '<p>Icon</p>',
		'src/lib/private/Icon.svelte.ts': 'export const state = 2;',
		'src/lib/Manual.svelte': '<p>Manual</p>',
		'src/lib/Manual.svelte.d.ts': 'export default class Manual {}'
	});
	expect_success(build(cwd));
});

test('validates component and rune module wildcards against their own runtime files', () => {
	const cwd = project({
		'package.json': JSON.stringify({
			name: 'library',
			type: 'module',
			peerDependencies: { svelte: '*' },
			exports: {
				'./*.svelte': { types: './dist/types/*.d.svelte.ts', svelte: './dist/src/*.svelte' },
				'./*.svelte.js': { types: './dist/types/*.svelte.d.ts', default: './dist/src/*.svelte.js' }
			}
		}),
		'src/lib/Button.svelte': '<p>Hi</p>',
		'src/lib/state.svelte.ts': 'export const state = $state({ count: 0 });'
	});
	expect_success(build(cwd));
	expect(fs.existsSync(path.join(cwd, 'dist/types/Button.d.svelte.ts'))).toBe(true);
	expect(fs.existsSync(path.join(cwd, 'dist/types/state.svelte.d.ts'))).toBe(true);
});

test.each(['js', 'ts'])(
	'generates distinct declarations for a component and its sibling .svelte.%s module',
	(ext) => {
		const cwd = project({
			'src/lib/Widget.svelte': '<script lang="ts">export let name: string;</script>',
			[`src/lib/Widget.svelte.${ext}`]: 'export const state = 1;',
			'src/lib/Widget.svelte.d.ts': 'export declare const state: number;'
		});
		const result = build(cwd);
		expect_success(result);
		expect(result.stderr).toContain('Generated Widget.svelte.d.ts overwrites');
		expect(fs.readFileSync(path.join(cwd, 'dist/types/Widget.d.svelte.ts'), 'utf8')).toContain(
			'name: string'
		);
		expect(fs.readFileSync(path.join(cwd, 'dist/types/Widget.svelte.d.ts'), 'utf8')).toContain(
			'state = 1'
		);
	}
);

test('preserves isolatedDeclarations for typed, inline and generic component props', () => {
	const config = JSON.parse(tsconfig);
	config.compilerOptions.isolatedDeclarations = true;
	config.compilerOptions.allowJs = false;
	config.compilerOptions.checkJs = false;
	const cwd = project({
		'tsconfig.json': JSON.stringify(config),
		'src/lib/Legacy.svelte': `<script lang="ts">
	export let name: string;
	export let count: number = 0;
</script>
<p>{name}: {count}</p>
`,
		'src/lib/Inline.svelte': `<script lang="ts">
	let { label, optional = 0 }: { label: string; optional?: number } = $props();
</script>
<p>{label}: {optional}</p>
`,
		'src/lib/Generic.svelte': `<script lang="ts" generics="T extends { id: string }">
	let { items }: { items: T[] } = $props();
</script>
{#each items as item}<p>{item.id}</p>{/each}
`,
		'src/lib/Empty.svelte': '<p>No script</p>\n',
		'src/lib/ordinary.ts': 'export function double(value: number): number { return value * 2; }\n',
		'src/lib/index.ts': `export { default as Legacy } from './Legacy.svelte';
export { default as Inline } from './Inline.svelte';
export { default as Generic } from './Generic.svelte';
export { default as Empty } from './Empty.svelte';
export { double } from './ordinary.js';
`
	});
	expect_success(build(cwd));
	expect(fs.readFileSync(path.join(cwd, 'tsconfig.json'), 'utf8')).toBe(JSON.stringify(config));
	for (const name of ['Legacy', 'Inline', 'Generic', 'Empty']) {
		expect(fs.existsSync(path.join(cwd, 'dist/types', `${name}.d.svelte.ts`))).toBe(true);
	}
	check_consumer(
		cwd,
		`import { Legacy, Inline, Generic, Empty, double } from 'typescript-test';
import type { ComponentProps } from 'svelte';
const legacy: ComponentProps<typeof Legacy> = { name: 'ok' };
// @ts-expect-error isolated declaration emit must retain required legacy props
const missingLegacy: ComponentProps<typeof Legacy> = {};
const inline: ComponentProps<typeof Inline> = { label: 'ok' };
// @ts-expect-error inline prop type remains string
const wrongInline: ComponentProps<typeof Inline> = { label: 1 };
const generic: ComponentProps<typeof Generic<{ id: string; extra: number }>> = { items: [{ id: 'ok', extra: 1 }] };
// @ts-expect-error generic constraints remain intact
const wrongGeneric: ComponentProps<typeof Generic> = { items: [{ extra: 1 }] };
const empty: ComponentProps<typeof Empty> = {};
// @ts-expect-error scriptless components have no props
const wrongEmpty: ComponentProps<typeof Empty> = { unknown: true };
const doubled: number = double(1);
// @ts-expect-error ordinary TS annotations remain intact
const wrongDouble: string = double(1);
`
	);
});

test('isolatedDeclarations ignores excluded JavaScript unless it is imported', () => {
	const cwd = project({
		'tsconfig.json': JSON.stringify({
			compilerOptions: { declaration: true, isolatedDeclarations: true },
			exclude: ['**/*.test.js']
		}),
		'src/lib/index.ts': 'export const answer: number = 42;',
		'src/lib/example.test.js': 'export const value = 1;'
	});
	expect_success(build(cwd));
	expect(walk(path.join(cwd, 'dist/types'))).toEqual(['index.d.ts']);

	write(path.join(cwd, 'src/lib/index.ts'), "export { value } from './example.test.js';");
	const result = build(cwd);
	expect(result.status).not.toBe(0);
	expect(result.stderr).toContain('Cannot generate declarations for example.test.js');
});

test('reports ordinary TypeScript isolated declaration errors instead of disabling the option', () => {
	const config = JSON.parse(tsconfig);
	config.compilerOptions.isolatedDeclarations = true;
	config.compilerOptions.allowJs = false;
	config.compilerOptions.checkJs = false;
	const cwd = project({
		'tsconfig.json': JSON.stringify(config),
		'src/lib/index.ts': 'export function identity(value: number) { return value; }\n'
	});
	const result = build(cwd);
	expect(result.status).not.toBe(0);
	expect(result.stdout + result.stderr).toMatch(/TS9039/);
	expect(fs.existsSync(path.join(cwd, 'dist'))).toBe(false);
});

test.each([false, true])(
	'rejects ordinary JSDoc JavaScript under isolatedDeclarations (handwritten declaration: %s)',
	(handwritten) => {
		const config = JSON.parse(tsconfig);
		config.compilerOptions.isolatedDeclarations = true;
		config.compilerOptions.allowJs = false;
		config.compilerOptions.checkJs = false;
		const source = `/**
 * @param {number} value
 * @returns {number}
 */
export function double(value) { return value * 2; }
`;
		const declaration = 'export declare function double(value: number): number;\n';
		const cwd = project({
			'tsconfig.json': JSON.stringify(config),
			'src/lib/ordinary.js': source,
			...(handwritten ? { 'src/lib/ordinary.d.ts': declaration } : {}),
			'src/lib/index.ts': "export { double } from './ordinary.js';\n"
		});
		const result = build(cwd);
		expect(result.status).not.toBe(0);
		expect(result.stderr).toContain(
			'Cannot generate declarations for ordinary.js with isolatedDeclarations enabled'
		);
		expect(fs.existsSync(path.join(cwd, 'dist'))).toBe(false);
	}
);

test.each([
	['JavaScript', '<script>export let count = 0;</script>\n<p>{count}</p>\n'],
	['JSDoc', '<script>/** @type {string} */\nexport let title;</script>\n<h1>{title}</h1>\n']
])('reports TypeScript isolated declaration errors in %s components', (_kind, source) => {
	const config = JSON.parse(tsconfig);
	config.compilerOptions.isolatedDeclarations = true;
	config.compilerOptions.allowJs = false;
	config.compilerOptions.checkJs = false;
	const cwd = project({
		'tsconfig.json': JSON.stringify(config),
		'src/lib/Component.svelte': source,
		'src/lib/index.ts': "export { default as Component } from './Component.svelte';\n"
	});
	const result = build(cwd);
	expect(result.status).not.toBe(0);
	expect(result.stdout + result.stderr).toMatch(/TS9010/);
	expect(fs.existsSync(path.join(cwd, 'dist'))).toBe(false);
});

test('accepts sourceMap-dependent options without emitting runtime source maps', () => {
	const config = JSON.parse(tsconfig);
	config.compilerOptions = {
		...config.compilerOptions,
		sourceMap: true,
		inlineSources: true,
		sourceRoot: './src',
		mapRoot: './maps'
	};
	const cwd = project({
		'tsconfig.json': JSON.stringify(config),
		'src/lib/Widget.svelte': '<script lang="ts">export let name: string;</script>',
		'src/lib/index.ts': "export { default as Widget } from './Widget.svelte';"
	});
	expect_success(build(cwd));
	const dist = path.join(cwd, 'dist');
	expect(walk(dist).sort()).toEqual([
		'src/Widget.svelte',
		'src/index.js',
		'types/Widget.d.svelte.ts',
		'types/index.d.ts'
	]);
	for (const file of ['Widget.svelte', 'index.js']) {
		expect(fs.readFileSync(path.join(dist, 'src', file), 'utf8')).not.toContain('sourceMappingURL');
	}
});

test('emits exact authored declaration maps when sourceMap is false', () => {
	const config = JSON.parse(tsconfig);
	config.compilerOptions.declarationMap = true;
	config.compilerOptions.sourceMap = false;
	const cwd = project({
		'tsconfig.json': JSON.stringify(config),
		'src/lib/Mapped.svelte': `<script lang="ts">
	let { label }: { label: string } = $props();
</script>
<p>{label}</p>
`,
		'src/lib/ordinary.ts': `export interface Value { amount: number }
export function double(value: Value): number {
	return value.amount * 2;
}
`,
		'src/lib/index.ts': `export { default as Mapped } from './Mapped.svelte';
export { double, type Value } from './ordinary.js';
`
	});
	expect_success(build(cwd));
	expect_declaration_map(cwd, 'Mapped.d.svelte.ts', 'Mapped.svelte', [
		['|label: string;', '{ |label: string }'],
		['label: |string;', 'label: |string }']
	]);
	expect_declaration_map(cwd, 'ordinary.d.ts', 'ordinary.ts', [
		['interface |Value', 'interface |Value'],
		['|amount: number;', '{ |amount: number }'],
		['function |double', 'function |double'],
		['value: |Value', 'value: |Value']
	]);
	expect(fs.existsSync(path.join(cwd, 'dist/src/ordinary.js.map'))).toBe(false);
	expect(fs.readFileSync(path.join(cwd, 'dist/src/ordinary.js'), 'utf8')).not.toContain(
		'sourceMappingURL'
	);
});

test.each([false, true])(
	'preprocesses custom extensions without mapping their raw source (mixed library: %s)',
	(mixed) => {
		const cwd = project({
			'svelte.config.js': `export default {
	extensions: ['.svelte', '.svx', '.svelte.md'],
	preprocess: {
		markup({ filename }) {
			if (!filename.endsWith('.svelte')) return { code: '<p>Preprocessed</p>' };
		}
	}
};`,
			'src/lib/Story.svx': '<svelte:element />',
			'src/lib/Guide.svelte.md': '<svelte:element />',
			...(mixed && {
				'src/lib/Widget.svelte': '<script lang="ts">export let name: string;</script>',
				'src/lib/index.ts': "export { default as Widget } from './Widget.svelte';"
			})
		});
		expect_success(build(cwd));
		const dist = path.join(cwd, 'dist');
		for (const name of ['Story.svelte', 'Guide.svelte']) {
			expect(fs.readFileSync(path.join(dist, 'src', name), 'utf8')).toBe('<p>Preprocessed</p>');
		}
		expect(walk(dist).sort()).toEqual([
			'src/Guide.svelte',
			'src/Story.svelte',
			...(mixed
				? ['src/Widget.svelte', 'src/index.js', 'types/Widget.d.svelte.ts', 'types/index.d.ts']
				: [])
		]);
	}
);

test('uses custom extensions explicitly configured on the project mapper', () => {
	const config = JSON.parse(tsconfig);
	config.compilerOptions.rewriteRelativeImportExtensions = true;
	config.contentMappers = [
		{
			package: '@sveltejs/ts-content-mapper',
			include: ['src/lib/**/*.svx'],
			extensions: ['.svx'],
			outputExtensions: { '.svx': '.svelte' }
		}
	];
	const cwd = project({
		'tsconfig.json': JSON.stringify(config),
		'svelte.config.js': "export default { extensions: ['.svelte', '.svx'] };",
		'src/lib/index.ts': "export { default as Story } from './Story.svx';",
		'src/lib/Story.svx': '<script lang="ts">export let title: string;</script>'
	});
	expect_success(build(cwd));
	expect(fs.readFileSync(path.join(cwd, 'dist/src/index.js'), 'utf8')).toContain('./Story.svelte');
	expect(fs.readFileSync(path.join(cwd, 'dist/types/Story.d.svelte.ts'), 'utf8')).toContain(
		'title: string'
	);
});

test('preserves a mapper selected by path in an extended config', () => {
	const cwd = project({
		'tsconfig.json': '{"extends":"./config/base.json"}',
		'config/shared/tsconfig.json': '{"contentMappers":[{"package":"@sveltejs/ts-content-mapper"}]}',
		'src/lib/Included.svelte': '<script>export let label;</script>',
		'src/lib/Excluded.svelte': '<svelte:element />'
	});
	const directory = path.join(cwd, 'config');
	const mapper = path.dirname(require.resolve('@sveltejs/ts-content-mapper/package.json'));
	write(
		path.join(directory, 'base.json'),
		JSON.stringify({
			extends: './shared/tsconfig.json',
			contentMappers: [
				{
					package: path.relative(directory, mapper).replaceAll('\\', '/'),
					include: ['../src/lib/Included.svelte']
				}
			]
		})
	);
	expect_success(build(cwd));
	expect(walk(path.join(cwd, 'dist/types'))).toEqual(['Included.d.svelte.ts']);
});

test('respects the project mapper include and uses dependency declarations', () => {
	const config = JSON.parse(tsconfig);
	config.contentMappers = [
		{
			package: '@sveltejs/ts-content-mapper',
			include: ['src/lib/Local.svelte'],
			options: { mode: 'ts' }
		}
	];
	const dependency = 'node_modules/fixture-svelte-dependency';
	const declaration = `import type { Component } from 'svelte';
declare const External: Component<{ published: string }>;
export default External;
`;
	const cwd = project({
		'tsconfig.json': JSON.stringify(config),
		[`${dependency}/package.json`]: JSON.stringify({
			name: 'fixture-svelte-dependency',
			version: '1.0.0',
			type: 'module',
			exports: { './External.svelte': './External.svelte' }
		}),
		// Claiming this source with the mapper must fail; its published declaration is valid.
		[`${dependency}/External.svelte`]: '<svelte:element />\n',
		[`${dependency}/External.d.svelte.ts`]: declaration,
		'src/lib/Excluded.svelte': '<p>Not mapped</p>',
		'src/lib/Manual.svelte': '<p>Also not mapped</p>',
		'src/lib/Manual.d.svelte.ts': declaration,
		'src/lib/Local.svelte': `<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import type External from 'fixture-svelte-dependency/External.svelte';
	let { dependency }: { dependency: ComponentProps<typeof External> } = $props();
</script>
<p>{dependency.published}</p>
`,
		'src/lib/index.ts': `export { default as Local } from './Local.svelte';
export { default as External } from 'fixture-svelte-dependency/External.svelte';
`
	});
	expect_success(build(cwd));
	expect(fs.existsSync(path.join(cwd, 'dist/types/Local.d.svelte.ts'))).toBe(true);
	expect(fs.existsSync(path.join(cwd, 'dist/src/Excluded.svelte'))).toBe(true);
	expect(fs.existsSync(path.join(cwd, 'dist/types/Excluded.d.svelte.ts'))).toBe(false);
	expect(fs.readFileSync(path.join(cwd, 'dist/types/Manual.d.svelte.ts'), 'utf8')).toBe(
		declaration
	);
	check_consumer(
		cwd,
		`import { Local, External } from 'typescript-test';
import type { ComponentProps } from 'svelte';
const local: ComponentProps<typeof Local> = { dependency: { published: 'ok' } };
// @ts-expect-error the included component's prop is required
const wrongLocal: ComponentProps<typeof Local> = {};
// @ts-expect-error imported props come from the dependency declaration
const wrongDependency: ComponentProps<typeof Local> = { dependency: { published: 1 } };
const external: ComponentProps<typeof External> = { published: 'ok' };
// @ts-expect-error the dependency's declared prop remains required
const missingExternal: ComponentProps<typeof External> = {};
`
	);
});

test.each([false, true])(
	'emits declarations without mapping nested node_modules (local components: %s)',
	(components) => {
		const dependency = 'src/lib/node_modules/fixture-nested';
		const cwd = project({
			[`${dependency}/package.json`]: JSON.stringify({
				name: 'fixture-nested',
				version: '1.0.0',
				type: 'module',
				exports: { './External.svelte': './External.svelte' }
			}),
			[`${dependency}/External.svelte`]: '<svelte:element />\n',
			[`${dependency}/External.d.svelte.ts`]: `import type { Component } from 'svelte';
declare const External: Component<{ published: string }>;
export default External;
`,
			'src/lib/Local.svelte': `<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import type External from 'fixture-nested/External.svelte';
	let { dependency }: { dependency: ComponentProps<typeof External> } = $props();
</script>
<p>{dependency.published}</p>
`,
			'src/lib/index.ts': `export { default as Local } from './Local.svelte';
export { default as External } from 'fixture-nested/External.svelte';
`
		});
		if (!components) {
			fs.rmSync(path.join(cwd, 'src/lib/Local.svelte'));
			write(
				path.join(cwd, 'src/lib/index.ts'),
				"export { default as External } from 'fixture-nested/External.svelte';\n"
			);
		}
		// Exercise only declaration emission, not the runtime walker's packaging of nested dependencies.
		expect_success(build(cwd, undefined, 'emit'));
		expect(fs.existsSync(path.join(cwd, 'dist/types/Local.d.svelte.ts'))).toBe(components);
		expect(fs.existsSync(path.join(cwd, 'dist/types/index.d.ts'))).toBe(true);
		expect(fs.existsSync(path.join(cwd, 'dist/types/node_modules'))).toBe(false);
	}
);

test('rewrites relative TypeScript imports and glob arguments without rewriting string contents', () => {
	const config = JSON.parse(tsconfig);
	config.compilerOptions.rewriteRelativeImportExtensions = true;
	config.compilerOptions.allowImportingTsExtensions = true;
	const cwd = project({
		'tsconfig.json': JSON.stringify(config),
		'src/lib/helper.ts': 'export const value = 42;\n',
		'src/lib/index.ts': `import { value } from './helper.ts';
export const answer = value;
export const single = import.meta.glob('./*.ts');
export const multiple = import.meta.glob(['./*.ts', '!../*.ts', 'some-package/*.ts']);
export const literal = 'import.meta.glob("./*.ts")';
`
	});
	expect_success(build(cwd));
	const output = fs.readFileSync(path.join(cwd, 'dist/src/index.js'), 'utf8');
	expect(output).toMatch(/from\s+['"]\.\/helper\.js['"]/);
	expect(output).toMatch(/import\.meta\.glob\(['"]\.\/\*\.js['"]\)/);
	expect(output).toContain('!../*.js');
	expect(output).toContain('some-package/*.ts');
	expect(output.replaceAll('\\"', '"')).toContain('import.meta.glob("./*.ts")');
});

test('changes only the inherited mapper mode and preserves relative includes', () => {
	const compiler_options = JSON.parse(tsconfig).compilerOptions;
	compiler_options.paths = { '$lib/*': ['../src/lib/*'] };
	const base = JSON.stringify({
		compilerOptions: compiler_options,
		contentMappers: [
			{
				package: '@sveltejs/ts-content-mapper',
				include: ['../src/lib/Widget.svelte', '../src/lib/JavaScript.svelte'],
				options: { mode: 'ts' }
			}
		]
	});
	const config = JSON.stringify({
		extends: './configs/base.json',
		compilerOptions: { noEmit: true },
		include: ['src/**/*']
	});
	const cwd = project({
		'tsconfig.json': config,
		'configs/base.json': base,
		'src/lib/Excluded.svelte': '<svelte:element />',
		'src/lib/Widget.svelte':
			'<script lang="ts">export let name: string;</script>\n<slot value={name} />\n',
		'src/lib/JavaScript.svelte':
			'<script>/** @type {string} */\nexport let title;</script>\n<h1>{title}</h1>\n',
		'src/lib/index.ts':
			"export { default as Widget } from '$lib/Widget.svelte';\nexport { default as JavaScript } from '$lib/JavaScript.svelte';\n"
	});
	expect_success(build(cwd));
	expect(fs.readFileSync(path.join(cwd, 'tsconfig.json'), 'utf8')).toBe(config);
	expect(fs.readFileSync(path.join(cwd, 'configs/base.json'), 'utf8')).toBe(base);
	check_consumer(
		cwd,
		`import { Widget, JavaScript } from 'typescript-test';
import type { ComponentProps } from 'svelte';
const widget: ComponentProps<typeof Widget> = { name: 'ok' };
// @ts-expect-error inherited mapper options must not lose component prop types
const wrongWidget: ComponentProps<typeof Widget> = { name: 1 };
const slot: InstanceType<typeof Widget>['$$slot_def']['default'] = { value: 'ok' };
// @ts-expect-error slot payload type remains string
const wrongSlot: InstanceType<typeof Widget>['$$slot_def']['default'] = { value: 1 };
const js: ComponentProps<typeof JavaScript> = { title: 'ok' };
// @ts-expect-error JS JSDoc survives inherited mapper configuration
const wrongJs: ComponentProps<typeof JavaScript> = { title: 1 };
`
	);
});

test('generated declarations and maps win only at matching output paths', () => {
	const config = JSON.parse(tsconfig);
	config.compilerOptions.declarationMap = true;
	const handwritten = `declare const Widget: import('svelte').Component<{ manual: string }>;
export default Widget;
`;
	const cwd = project({
		'tsconfig.json': JSON.stringify(config),
		'src/lib/Widget.svelte': '<script lang="ts">export let generated: number;</script>',
		'src/lib/Widget.d.svelte.ts': handwritten,
		'src/lib/Widget.d.svelte.ts.map': '{}',
		'src/lib/Widget.svelte.d.ts': handwritten,
		'src/lib/index.js': "export { default as Widget } from './Widget.svelte';",
		'src/lib/index.d.ts': 'export type Manual = string;'
	});
	const result = build(cwd);
	expect_success(result);
	expect(result.stderr).toContain('Generated index.d.ts overwrites');
	expect(result.stderr).toContain('Generated Widget.d.svelte.ts overwrites');
	expect(result.stderr).not.toContain('Widget.svelte.d.ts');
	const types = path.join(cwd, 'dist/types');
	expect(fs.readFileSync(path.join(types, 'Widget.svelte.d.ts'), 'utf8')).toBe(handwritten);
	expect(fs.readFileSync(path.join(types, 'Widget.d.svelte.ts.map'), 'utf8')).toContain(
		'Widget.svelte'
	);
	expect(fs.readFileSync(path.join(cwd, 'src/lib/Widget.d.svelte.ts'), 'utf8')).toBe(handwritten);
	check_consumer(
		cwd,
		`import { Widget } from 'typescript-test';
import type { ComponentProps } from 'svelte';
const generated: ComponentProps<typeof Widget> = { generated: 1 };
// @ts-expect-error the generated props take precedence
const manual: ComponentProps<typeof Widget> = { manual: 'ok' };`
	);
});

test.each(['types.d.ts', 'types.d.mts', 'types.d.cts', 'styles.d.css.ts'])(
	'copies %s when no declaration is generated at its path',
	(filename) => {
		const handwritten = 'export interface Manual { value: string }';
		const cwd = project({
			[`src/lib/${filename}`]: handwritten,
			'src/lib/index.ts': 'export const answer = 42;'
		});
		const result = build(cwd);
		expect_success(result);
		expect(fs.readFileSync(path.join(cwd, 'dist/types/index.d.ts'), 'utf8')).toContain(
			'answer = 42'
		);
		expect(fs.readFileSync(path.join(cwd, 'dist/types', filename), 'utf8')).toBe(handwritten);
	}
);

test('handwritten declarations do not suppress declaration generation errors', () => {
	const cwd = project({
		'src/lib/Widget.svelte':
			'<script module lang="ts">export const Box = class { private value = 1; };</script>',
		'src/lib/Widget.d.svelte.ts': 'export declare const Box: new () => {};'
	});
	const result = build(cwd);
	expect(result.status).not.toBe(0);
	expect(result.stderr).toMatch(/Widget\.svelte.*TS4094/);
	expect(fs.existsSync(path.join(cwd, 'dist'))).toBe(false);
});

test('resolves JSON re-exports from declarations without bypassing handwritten types', () => {
	const cwd = project({
		'src/lib/index.ts': `import my_data from './data.json' with { type: 'json' };
import * as $data from './data.json' with { type: 'json' };
export type Data = typeof my_data;
export type Namespace = typeof $data;
export { default as data } from './data.json' with { type: 'json' };
export * from './nested/values.js';`,
		'src/lib/nested/values.ts': `export { default as aliased } from '#lib/data.json';
export { default as legacy } from '../legacy.json';
export { default as native } from './native.json';`,
		'src/lib/data.json': '{ "answer": 42 }',
		'src/lib/legacy.json': '{}',
		'src/lib/legacy.json.d.ts': 'declare const value: { legacy: true }; export default value;',
		'src/lib/nested/native.json': '{}',
		'src/lib/nested/native.d.json.ts':
			'declare const value: { native: true }; export default value;'
	});
	expect_success(build(cwd));
	expect(fs.readFileSync(path.join(cwd, 'dist/src/index.js'), 'utf8')).toContain('./data.json');
	expect(fs.readFileSync(path.join(cwd, 'dist/src/nested/values.js'), 'utf8')).toContain(
		'../data.json'
	);
	check_consumer(
		cwd,
		`import { data, aliased, legacy, native } from 'typescript-test';
const answer: number = data.answer;
const other: number = aliased.answer;
// @ts-expect-error the JSON import must not degrade to any
const wrong: string = data.answer;
const a: true = legacy.legacy;
const b: true = native.native;`
	);
});

test('does not generate declarations for imported JSON', () => {
	const config = JSON.parse(tsconfig);
	config.compilerOptions.resolveJsonModule = true;
	const cwd = project({
		'tsconfig.json': JSON.stringify(config),
		'src/lib/data.json': '{ "answer": 42 }',
		'src/lib/index.ts': `import data from './data.json';
export const answer = data.answer;
export type Data = typeof import('./data.json', { with: { type: 'json' } });`
	});
	expect_success(build(cwd));
	const declaration = fs.readFileSync(path.join(cwd, 'dist/types/index.d.ts'), 'utf8');
	expect(declaration).toContain('answer: number');
	expect(declaration).toContain('../src/data.json');
	expect(fs.existsSync(path.join(cwd, 'dist/types/data.d.json.ts'))).toBe(false);
});

test('still checks syntax in implementations with handwritten declarations', () => {
	const cwd = project({
		'src/lib/index.js': 'export const x = ;',
		'src/lib/index.d.ts': 'export declare const x: number;'
	});
	const result = build(cwd);
	expect(result.status).not.toBe(0);
	expect(result.stderr).toContain('TS1109');
});

test('rejects invalid compiler options before publishing dist', () => {
	const cwd = project({
		'tsconfig.json': '{ "compilerOptions": { "target": "not-a-target" } }',
		'src/lib/index.ts': 'export const value = 1;\n'
	});
	const result = build(cwd);
	expect(result.status).not.toBe(0);
	expect(result.stdout + result.stderr).toMatch(/TS6046/);
	expect(fs.existsSync(path.join(cwd, 'dist'))).toBe(false);
});

test('builds an assets-only library without no-input diagnostics or declarations', () => {
	const cwd = project({ 'src/lib/asset.txt': 'unchanged\n' });
	const result = build(cwd);
	expect_success(result);
	const [finished] = lifecycle_reports(result);
	expect_closed(finished, 0);
	expect(walk(path.join(cwd, 'dist'))).toEqual(['src/asset.txt']);
	expect(fs.readFileSync(path.join(cwd, 'dist/src/asset.txt'), 'utf8')).toBe('unchanged\n');
});

test.each([
	{
		name: 'Svelte parser/transform errors',
		file: 'Broken.svelte',
		source: '<script lang="ts">let value = 1;</script>\n{value}<svelte:element />\n',
		code: /svelte-1/
	},
	{
		name: 'authored interfaces in JavaScript components',
		file: 'Broken.svelte',
		source: '<script>interface Authored { value: string }\nexport let title;</script>\n',
		code: /TS8006/
	},
	{
		name: 'authored annotations in JavaScript components',
		file: 'Broken.svelte',
		source: '<script>export let value: number = 1;</script>\n',
		code: /TS8010/
	},
	{
		name: 'ordinary JavaScript annotations outside mapped components',
		file: 'index.js',
		source: 'export let value: number = 1;\n',
		code: /TS8010/
	},
	{
		name: 'ordinary TypeScript syntax errors',
		file: 'index.ts',
		source: 'export const broken = ;\n',
		code: /TS1109/
	},
	{
		name: 'declaration serialization errors',
		file: 'Broken.svelte',
		source: '<script module lang="ts">export const Bad = class { private value = 1; };</script>\n',
		code: /TS4094/
	}
])('rejects $name before publishing dist', ({ file, source, code }) => {
	const cwd = project({ [`src/lib/${file}`]: source });
	const result = build(cwd);
	expect(result.status).not.toBe(0);
	expect(result.stdout + result.stderr).toMatch(code);
	expect(fs.existsSync(path.join(cwd, 'dist'))).toBe(false);
});
