import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { crawl } from './crawl.js';

const fixtures = fileURLToPath(new URL('./fixtures', import.meta.url));

test.each(fs.readdirSync(fixtures))('%s', (fixture) => {
	const input = fs.readFileSync(`${fixtures}/${fixture}/input.html`, 'utf8');
	const expected = JSON.parse(fs.readFileSync(`${fixtures}/${fixture}/output.json`, 'utf8'));
	const output = crawl(input, '/');
	expect(output).toEqual(expected);
});

test('skips comments and CDATA sections', () => {
	const html =
		'<!--[--><a href="/a"></a><!--]--><!----><!-- <a href="/comment"></a> -->' +
		'<![CDATA[ <a href="/cdata"></a> ]]><a href="/b"></a>';

	expect(crawl(html, '/').hrefs).toEqual(['/a', '/b']);

	// unterminated, or cut off inside a delimiter, at the very end of the document
	for (const end of [
		'<!',
		'<!-',
		'<!--',
		'<!-- <a href="/comment"></a> --',
		'<![CDATA',
		'<![CDATA[ <a href="/cdata"></a> ]]'
	]) {
		expect(crawl(html + end, '/').hrefs).toEqual(['/a', '/b']);
	}
});
