import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { assert, test } from 'vitest';
import { adapters } from '../adapters.js';

test('adapter versions are up to date', () => {
	const changesets = new URL('../../../.changeset/', import.meta.url);
	const pending = readdirSync(changesets)
		.filter((file) => file.endsWith('.md'))
		.map((file) => readFileSync(new URL(file, changesets), 'utf-8').split('---')[1]);

	for (const adapter of adapters) {
		const dir = adapter.module.replace('@sveltejs/', '');
		const package_json = new URL(`../../${dir}/package.json`, import.meta.url);
		if (!existsSync(package_json)) {
			continue;
		}

		/** @type {{ version: string }} */
		const { version } = JSON.parse(readFileSync(package_json, 'utf-8'));
		const major = Number(version.split('.')[0]);

		// check if we have a major release planned
		const planned = new RegExp(`^['"]?${adapter.module}['"]?:\\s*['"]?major['"]?\\s*$`, 'm');
		const next = pending.some((frontmatter) => planned.test(frontmatter)) ? major + 1 : major;

		assert.equal(adapter.version, String(next), `${adapter.name} adapter is outdated`);
	}
});
