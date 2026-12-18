import { globSync, readFileSync } from 'node:fs';

// pnpm keeps a version that never reached the registry, whatever the pending bumps are,
// which gives that version a second changelog section.
for (const file of globSync('packages/*/CHANGELOG.md')) {
	const [newest, previous] = readFileSync(file, 'utf8').match(/^## .+$/gm) ?? [];

	if (newest && newest === previous) {
		console.error(`${file}: ${newest.slice(3)} was versioned but never published.`);
		console.error('Rerun the Release run that should have published it before versioning again.');
		process.exitCode = 1;
	}
}
