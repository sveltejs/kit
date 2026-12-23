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

const link = '<a href="/skipped"></a>';

test.each([
	['a comment', `<!--[--><!----><!-- ${link} -- ${link} -->`],
	['an empty comment', '<!-->'],
	['a comment closed with --!>', `<!-- ${link} --!>`],
	['CDATA, which HTML ends at the first >', '<![CDATA[ <a href="/skipped">'],
	['a script', `<script src="/skipped">${link}</script>`],
	['a title', `<title>${link}</title>`],
	['an iframe', `<iframe>${link}</iframe>`],
	['a custom element that starts like a style', '<style-guide>']
])('finds a link after %s', (_, html) => {
	expect(crawl(html + '<a href="/found" href="/repeated"></a>', '/').hrefs).toEqual(['/found']);
});

test.each(['<!--', '<script>', '<style>', '<textarea>'])('skips an unclosed %s', (html) => {
	expect(crawl(html + link + link, '/').hrefs).toEqual([]);
});

test('separates the URLs in a srcset', () => {
	const srcset = '/a 1x,/b 2x, /c,d 3x,/e, /f';
	expect(crawl(`<img srcset="${srcset}">`, '/').hrefs).toEqual(['/a', '/b', '/c,d', '/e', '/f']);
});
