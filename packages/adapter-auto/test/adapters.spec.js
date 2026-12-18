import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { assert, test } from 'vitest';
import { adapters } from '../adapters.js';

test('adapter versions are up to date', () => {
	const changesets = new URL('../../../.changeset/', import.meta.url);

	/** @type {Set<string>} */
	const majors = new Set();

	for (const file of readdirSync(changesets)) {
		if (!file.endsWith('.md') || file.toLowerCase() === 'readme.md') continue;

		const lines = readFileSync(new URL(file, changesets), 'utf-8')
			.replace(/^\uFEFF/, '')
			.split('\n')
			.map((line) => line.trim());

		// pnpm reads the frontmatter as YAML. Only one release per line is read here,
		// and any other line fails the test, so that a planned major is never missed.
		for (const line of lines.slice(1, lines.indexOf('---', 1))) {
			if (!line || line.startsWith('#')) continue;

			const release = /^(['"]?)([\w@./-]+)\1:\s+(['"]?)(none|patch|minor|major)\3(\s+#.*)?$/.exec(
				line
			);
			assert.ok(release, `cannot read "${line}" in .changeset/${file}`);

			if (release[4] === 'major') majors.add(release[2]);
		}
	}

	for (const adapter of adapters) {
		const dir = adapter.module.replace('@sveltejs/', '');
		const package_json = new URL(`../../${dir}/package.json`, import.meta.url);
		if (!existsSync(package_json)) {
			continue;
		}

		/** @type {{ version: string }} */
		const { version } = JSON.parse(readFileSync(package_json, 'utf-8'));
		const major = Number(version.split('.')[0]);

		const next = majors.has(adapter.module) ? major + 1 : major;

		assert.equal(adapter.version, String(next), `${adapter.name} adapter is outdated`);
	}
});
