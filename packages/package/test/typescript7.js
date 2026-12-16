import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const native = path.dirname(require.resolve('@typescript/native/package.json'));

/**
 * Shadow only TypeScript so the package uses TS7 for both imports and require.resolve,
 * while all other dependencies still resolve from the workspace.
 * @returns {string}
 */
export function create_typescript7_package() {
	const root = fs.mkdtempSync(path.join(import.meta.dirname, '.typescript7-'));
	fs.mkdirSync(path.join(root, 'node_modules'));
	fs.symlinkSync(native, path.join(root, 'node_modules/typescript'), 'junction');
	fs.cpSync(path.join(import.meta.dirname, '../src'), path.join(root, 'src'), { recursive: true });
	return root;
}
