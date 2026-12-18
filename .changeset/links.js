import { execFileSync } from 'node:child_process';
import { globSync, readFileSync, writeFileSync } from 'node:fs';

const repo = 'https://github.com/sveltejs/kit';

// `pnpm version -r` copies each summary into the changelog as written,
// so the link to the pull request has to be in the summary beforehand.
for (const file of globSync('.changeset/*.md')) {
	// The newest commit on this branch that added the file is the squashed or merged pull request.
	const [sha, subject] = execFileSync(
		'git',
		['log', '-1', '--first-parent', '-m', '--diff-filter=A', '--format=%H%n%s', '--', file],
		{ encoding: 'utf8' }
	).split('\n');
	if (!sha) continue;

	const pr = /\(#(\d+)\)$|^Merge pull request #(\d+) /.exec(subject);
	const link = pr
		? `[#${pr[1] ?? pr[2]}](${repo}/pull/${pr[1] ?? pr[2]})`
		: `[\`${sha.slice(0, 7)}\`](${repo}/commit/${sha})`;

	const changeset = readFileSync(file, 'utf8');
	writeFileSync(file, changeset.replace(/^(---\n[^]*?\n---\n\s*.+)/, `$1 (${link})`));
}
