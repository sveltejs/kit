import { execFileSync } from 'node:child_process';
import { globSync, readFileSync, writeFileSync } from 'node:fs';

// `pnpm version -r` copies each summary into the changelog as written,
// so the link to the pull request has to be in the summary beforehand.
for (const file of globSync('.changeset/*.md')) {
	const subject = execFileSync('git', ['log', '--diff-filter=A', '--format=%s', '--', file], {
		encoding: 'utf8'
	});
	const pr = /\(#(\d+)\)\s*$/.exec(subject)?.[1];
	if (!pr) continue;

	const link = `([#${pr}](https://github.com/sveltejs/kit/pull/${pr}))`;
	const changeset = readFileSync(file, 'utf8');
	writeFileSync(file, changeset.replace(/^(---\n[^]*?\n---\n\s*.+)/, `$1 ${link}`));
}
