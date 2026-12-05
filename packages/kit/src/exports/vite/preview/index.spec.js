import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { create_file_map } from './index.js';

const out_dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-preview-'));

/**
 * @param {string} file
 */
function write(file) {
	const dest = path.join(out_dir, 'output', file);
	fs.mkdirSync(path.dirname(dest), { recursive: true });
	fs.writeFileSync(dest, '');
}

afterAll(() => {
	fs.rmSync(out_dir, { recursive: true, force: true });
});

test('does not map a prerendered path to a file outside the prerendered directories', () => {
	write('client/favicon.png');
	write('prerendered/pages/a.html');
	write('secret.txt');

	const config = /** @type {import('types').ValidatedConfig} */ ({
		outDir: out_dir,
		appDir: '_app',
		paths: { base: '' }
	});

	const files = create_file_map(config, '', new Set(['/a', '/x/../../../secret.txt']));

	expect(files.get('/a')).toMatchObject({
		file: path.join(out_dir, 'output/prerendered/pages/a.html')
	});
	expect(files.has('/x/../../../secret.txt')).toBe(false);
});
