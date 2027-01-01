import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { crawl } from './crawl.js';

/**
 * @param {string} html
 * @param {string} [page]
 */
function find(html, page = 'https://site.test/') {
	const { ids, links, invalid } = crawl(html, new URL(page));
	return { ids, hrefs: links.map((url) => url.pathname + url.search + url.hash), invalid };
}

const fixtures = fileURLToPath(new URL('./fixtures', import.meta.url));

test.each(fs.readdirSync(fixtures))('%s', (fixture) => {
	const input = fs.readFileSync(`${fixtures}/${fixture}/input.html`, 'utf8');
	const expected = JSON.parse(fs.readFileSync(`${fixtures}/${fixture}/output.json`, 'utf8'));
	expect(find(input)).toEqual(expected);
});

const link = '<a href="/skipped"></a>';

test.each([
	['a comment', `<!--[--><!----><!-- ${link} -- ${link} -->`],
	['an empty comment', '<!-->'],
	['a comment closed with --!>', `<!-- ${link} --!>`],
	['CDATA', `<svg><metadata><![CDATA[<p>${link}</p>]]></metadata></svg>`],
	['a self-closing title in an svg', '<svg><title/></svg>'],
	['a script', `<script src="/skipped">${link}</script>`],
	['a title', `<title>${link}</title>`],
	['an iframe', `<iframe>${link}</iframe>`],
	['a custom element that starts like a style', '<style-guide>']
])('finds a link after %s', (_, html) => {
	expect(find(html + '<a href="/found" href="/repeated"></a>').hrefs).toEqual(['/found']);
});

test.each(['<!--', '<script>', '<style>', '<textarea>'])('skips an unclosed %s', (html) => {
	expect(find(html + link + link).hrefs).toEqual([]);
});

test('separates the URLs in a srcset', () => {
	const srcset = '/a 1x,/b 2x, /c,d 3x,/e, /f\u3000g';
	expect(find(`<img srcset="${srcset}">`).hrefs).toEqual([
		'/a',
		'/b',
		'/c,d',
		'/e',
		'/f%E3%80%80g'
	]);
});

test.each([
	['a relative link', 'b', '/docs/b'],
	['a fragment', '#b', '/docs/100%25#b'],
	['our own origin', 'https://example.com/b', '/b'],
	['another origin', 'https://example.org/b'],
	['another origin that starts with ours', 'https://example.com.evil/b'],
	['a protocol-relative link', '//example.com/b'],
	['a protocol-relative link after a space', ' //example.com/b'],
	['a protocol-relative link with a backslash', '/\\example.com/b'],
	['a protocol-relative link to another origin', ' //example.org/b'],
	['a path that starts with //', 'https://example.com//b'],
	['a blob', 'blob:https://example.com/b']
])('resolves %s', (_, href, ...expected) => {
	expect(find(`<a href="${href}"></a>`, 'https://example.com/docs/100%25').hrefs).toEqual(expected);
});

test('reports links that cannot be parsed or decoded as they were written', () => {
	const html = ['http://', './100%?a=1', '//example.org/%', 'https://example.org/%']
		.map((href) => `<a href="${href}"></a>`)
		.join('');

	expect(find(html, 'https://site.test/docs/a')).toEqual({
		ids: [],
		hrefs: [],
		invalid: ['http://', './100%?a=1']
	});
});

test.each([
	['/first/', '/first/c'],
	['', '/c'],
	['at://did:plc:base', '/c']
])('uses the first <base> when its href is "%s"', (href, expected) => {
	const html = `<base target="_blank"><base href="${href}"><base href="/second/"><a href="c"></a>`;
	expect(find(html).hrefs).toEqual([expected]);
});

test('resolves links against a <base> with another origin', () => {
	expect(find('<base href="//example.org/b/"><a href="c"></a><a href="/d"></a>').hrefs).toEqual([]);
});

test('ignores inert template contents but keeps the template id and subsequent links', () => {
	const html = `
		<template id="card">
			<base href="/wrong/">
			<a id="placeholder" href="/missing"></a>
			<template><img src="/nested.png"></template>
			<script>const end = '</template>';</script>
			<!-- </template> -->
			<a href="/still-inert"></a>
		</template>
		<a href="next"></a>
	`;

	expect(find(html, 'https://site.test/docs/')).toEqual({
		ids: ['card'],
		hrefs: ['/docs/next'],
		invalid: []
	});
});

test.each(['open', 'closed', 'OpEn'])('crawls declarative shadow roots (%s)', (mode) => {
	const html = `
		<my-nav>
			<template id="removed" shadowrootmode="${mode}">
				<a href="/about"></a>
				<template><a href="/hidden"></a></template>
				<img src="/logo.png">
			</template>
		</my-nav>
	`;

	expect(find(html)).toEqual({ ids: [], hrefs: ['/about', '/logo.png'], invalid: [] });
});

test('keeps invalid shadow modes and nested declarative templates inert', () => {
	const html = `
		<template id="card" shadowrootmode="invalid">
			<my-nav><template shadowrootmode="open"><a href="/hidden"></a></template></my-nav>
			<a href="/still-hidden"></a>
		</template>
		<a href="/after"></a>
	`;

	expect(find(html)).toEqual({ ids: ['card'], hrefs: ['/after'], invalid: [] });
});
