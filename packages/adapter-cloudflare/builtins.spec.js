import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { create_stubs, replace_stubs } from './builtins.js';

test('stand-ins can be imported but throw when used', async () => {
	for (const [module, stub] of create_stubs()) {
		if (module === 'cloudflare:workers') continue;
		const exports = /** @type {Record<string, new () => unknown>} */ (
			await import(new URL(stub, import.meta.url).href)
		);
		for (const [name, value] of Object.entries(exports)) {
			if (name === 'retryable') continue;
			expect(() => new value()).toThrow(`Cannot use ${module} outside the Workers runtime`);
		}
	}
});

test('restores quoted builtin specifiers without shifting source-map columns', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-cloudflare-builtins-'));
	const stubs = create_stubs();
	const imports = [...stubs.values()]
		.flatMap((stub) => [
			`import '${stub}';`,
			`export * from "${stub}";`,
			// The minifier emits backticks for dynamic import specifiers.
			`import(\`${stub}\`);`
		])
		.join('\n');
	const marker = '\nconsole.log("after imports");';
	const source = imports + marker;
	try {
		fs.mkdirSync(path.join(root, 'nested'));
		const file = path.join(root, 'nested/chunk.js');
		fs.writeFileSync(file, source);
		fs.writeFileSync(`${file}.map`, source);
		replace_stubs(root, stubs);
		const restored = fs.readFileSync(file, 'utf8');
		for (const [module, stub] of stubs) {
			expect(restored).toContain(`import '${module}'`);
			expect(restored).toContain(`export * from "${module}"`);
			expect(restored).toContain(`import(\`${module}\``);
			expect(restored).not.toContain(stub);
		}
		expect(restored.indexOf(marker)).toBe(source.indexOf(marker));
		expect(restored.split('\n').map((line) => line.length)).toEqual(
			source.split('\n').map((line) => line.length)
		);
		expect(fs.readFileSync(`${file}.map`, 'utf8')).toBe(source);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});
