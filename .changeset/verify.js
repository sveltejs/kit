import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Older sections list dependencies too, so only what `pnpm version -r` just wrote is checked.
const written = execFileSync('git', ['diff', '--name-only', '--', 'packages/*/CHANGELOG.md'], {
	encoding: 'utf8'
});

for (const changelog of written.split('\n').filter(Boolean)) {
	const [, newest, previous] = readFileSync(changelog, 'utf8').split(/^## /m);
	const version = newest.slice(0, newest.indexOf('\n'));

	// pnpm keeps a version that never reached the registry, whatever the pending bumps are,
	// which gives that version a second changelog section.
	if (previous?.startsWith(`${version}\n`)) {
		console.error(`${changelog}: ${version} was versioned but never published.`);
		console.error('Rerun the Release run that should have published it before versioning again.');
		process.exitCode = 1;
	}

	// pnpm releases a package when a dependency's new version leaves the range it declares.
	// It rewrites a `workspace:^` range on publish, but publishes a spelled-out one unchanged.
	const manifest = changelog.replace('CHANGELOG.md', 'package.json');
	const { dependencies, optionalDependencies, peerDependencies } = JSON.parse(
		readFileSync(manifest, 'utf8')
	);
	const ranges = { ...dependencies, ...optionalDependencies, ...peerDependencies };
	const [, updated = ''] = newest.split('- Updated dependencies:\n');

	for (const [, dependency, name] of updated.matchAll(/^ {2}- ((.+)@.+)$/gm)) {
		if (/^workspace:[\^~*]$/.test(ranges[name])) continue;

		console.error(`${manifest}: "${ranges[name]}" excludes ${dependency}.`);
		console.error('Widen the range before versioning again.');
		process.exitCode = 1;
	}
}
