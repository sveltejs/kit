import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { mock } from 'node:test';
import { EventEmitter, once } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import { API, Program } from 'typescript/async';
import { load_config } from '../src/config.js';
import { build, watch } from '../src/index.js';
import { create_compiler } from '../src/typescript.js';
import { scan } from '../src/utils.js';

const [, , action, config] = process.argv;
const cwd = process.cwd();
const input = path.resolve('src/lib');
const output = path.resolve('dist');
const alias = { $lib: input };
const tsconfig = config ? path.resolve(config) : undefined;
const options = {
	cwd,
	input,
	output,
	preserve_output: false,
	types: true,
	tsconfig,
	config: { alias, ...(await load_config()) }
};
const index = path.join(input, 'index.ts');
const value = path.join(input, 'value.ts');

// Observe the public API used by the package, without replacing the native compiler.
const read = mock.method(API.prototype, 'readConfigFile');
const snapshot = mock.method(API.prototype, 'createSnapshot');
const original_transpile = API.prototype.transpileModule;
const transpile = mock.method(API.prototype, 'transpileModule');
const close = mock.method(API.prototype, 'close');
const project_emit = mock.method(Program.prototype, 'emitToString');
const selective_emit = mock.method(Program.prototype, 'getDeclarationEmit');

/** @param {string} stage */
function report(stage) {
	const instances = new Set();
	for (const method of [read, snapshot, transpile, close]) {
		for (const call of method.mock.calls) instances.add(call.this);
	}
	/** @type {Record<string, string>} */
	const outputs = {};
	for (const name of ['src/value.js', 'types/value.d.ts', 'types/value.d.ts.map', 'src/index.js']) {
		const file = path.join(output, name);
		if (fs.existsSync(file)) outputs[name] = fs.readFileSync(file, 'utf8');
	}
	const data = {
		stage,
		instances: instances.size,
		closed: close.mock.callCount(),
		project_emits: project_emit.mock.callCount(),
		selective_emits: selective_emit.mock.callCount(),
		outputs
	};
	console.log('COMPILER_LIFECYCLE=' + JSON.stringify(data));
}

async function emit() {
	const compiler = create_compiler(cwd);
	const declarations = () =>
		compiler.emit_dts(input, output, output, alias, scan(input, ['.svelte']), tsconfig);
	try {
		if (action === 'emit') {
			await declarations();
		} else {
			report('compiler-created');
			await Promise.all([
				compiler.load_tsconfig(tsconfig, index),
				compiler.transpile_ts(tsconfig, index, fs.readFileSync(index, 'utf8')),
				compiler.transpile_ts(tsconfig, value, fs.readFileSync(value, 'utf8')),
				declarations()
			]);
		}
	} finally {
		await compiler.close();
	}
}

async function run_watch() {
	const session = await watch(options);
	/**
	 * @param {string} file
	 * @param {string} source
	 */
	function change(file, source) {
		const finished = session.settled();
		fs.writeFileSync(file, source);
		session.watcher.emit('all', 'change', file);
		return finished;
	}

	try {
		await session.ready;
		// Drive batches deterministically instead of waiting for OS notifications.
		session.watcher.unwatch(input);
		report('watch-initial');

		if (action === 'watch-unlink') {
			const finished = session.settled();
			fs.unlinkSync(value);
			session.watcher.emit('all', 'unlink', value);
			await finished;
			return;
		}

		if (action === 'watch-lifecycle') {
			await change(value, "export const value = 'watch-updated';\n");
			report('watch-file');
			await change(value, 'export const broken = ;\n');
			report('watch-error');
			await change(value, "export const value = 'watch-recovered';\n");
			report('watch-recovered');
			assert.ok(tsconfig);
			const config = JSON.parse(fs.readFileSync(tsconfig, 'utf8'));
			config.compilerOptions.target = 'ES2018';
			await change(tsconfig, JSON.stringify(config));
			await change(index, fs.readFileSync(index, 'utf8') + '\nexport const after_config = true;\n');
			report('watch-config');
			return;
		}

		const update = "export const value = 'shutdown-updated';\n";
		if (action === 'watch-pending') {
			const finished = change(value, update);
			await session.close();
			await finished;
			return;
		}

		// Hold one real transpilation so close() must wait for the running batch.
		const gate = new EventEmitter();
		transpile.mock.mockImplementationOnce(
			/** @this {API} */ async function (...args) {
				gate.emit('started');
				await once(gate, 'release');
				return original_transpile.apply(this, args);
			}
		);
		const finished = change(value, update);
		await once(gate, 'started');
		const closing = session.close();
		try {
			assert.equal(await Promise.race([closing.then(() => true), setImmediate(false)]), false);
			report('watch-closing');
		} finally {
			gate.emit('release');
		}
		await closing;
		await finished;
	} finally {
		// Also exercises repeated close() after a pending or in-flight change.
		await session.close();
	}
}

try {
	if (action === 'emit' || action === 'compiler-concurrent') {
		await emit();
	} else if (action.startsWith('watch-')) {
		await run_watch();
	} else {
		await build(options);
		if (action === 'build-twice') {
			report('first-build');
			fs.writeFileSync(value, "export const value = 'updated';\n");
			await build(options);
		}
	}
} finally {
	report('finished');
}
