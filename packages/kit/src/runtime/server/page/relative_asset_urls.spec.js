import { expect, test } from 'vitest';
import { relativize_asset_urls } from './relative_asset_urls.js';

const from = '/_app/immutable/';
const to = '../../_app/immutable/';

test('rewrites URL attributes', () => {
	expect(relativize_asset_urls('<img src="/_app/immutable/assets/a.png" alt="">', from, to)).toBe(
		'<img src="../../_app/immutable/assets/a.png" alt="">'
	);
	expect(relativize_asset_urls('<video poster="/_app/immutable/assets/a.png">', from, to)).toBe(
		'<video poster="../../_app/immutable/assets/a.png">'
	);
	expect(
		relativize_asset_urls('<link rel="icon" href="/_app/immutable/assets/a.svg">', from, to)
	).toBe('<link rel="icon" href="../../_app/immutable/assets/a.svg">');
});

test('rewrites every srcset candidate', () => {
	expect(
		relativize_asset_urls(
			'<img srcset="/_app/immutable/assets/a.png 1x, /_app/immutable/assets/b.png 2x,/_app/immutable/assets/c.png 3x">',
			from,
			to
		)
	).toBe(
		'<img srcset="../../_app/immutable/assets/a.png 1x, ../../_app/immutable/assets/b.png 2x,../../_app/immutable/assets/c.png 3x">'
	);
});

test('rewrites url() in a style attribute, quoted or not', () => {
	expect(
		relativize_asset_urls(
			'<div style="background: url(/_app/immutable/assets/a.png); mask: url(&quot;/_app/immutable/assets/b.svg&quot;), url(\'/_app/immutable/assets/c.svg\')">',
			from,
			to
		)
	).toBe(
		'<div style="background: url(../../_app/immutable/assets/a.png); mask: url(&quot;../../_app/immutable/assets/b.svg&quot;), url(\'../../_app/immutable/assets/c.svg\')">'
	);
});

test('leaves text, other attributes and other origins alone', () => {
	const html =
		'<meta property="og:image" content="/_app/immutable/assets/a.png"><a href="https://example.com/_app/immutable/assets/a.png">/_app/immutable/assets/a.png</a><img src="/static/_app/immutable/a.png">';
	expect(relativize_asset_urls(html, from, to)).toBe(html);
});

test('handles a base path', () => {
	expect(
		relativize_asset_urls(
			'<img src="/my.base/_app/immutable/assets/a.png"><img src="/myxbase/_app/immutable/assets/a.png">',
			'/my.base/_app/immutable/',
			'.././_app/immutable/'
		)
	).toBe(
		'<img src=".././_app/immutable/assets/a.png"><img src="/myxbase/_app/immutable/assets/a.png">'
	);
});

test('leaves markup shown as text and raw text elements alone', () => {
	const html = [
		'<p>use &lt;img src="/_app/immutable/assets/a.png"&gt;</p>',
		'<script>const s = \'<img src="/_app/immutable/assets/a.png">\';</script>',
		'<script type="application/ld+json">{"image": "<img src=\\"/_app/immutable/assets/a.png\\">"}</script>',
		'<style>.a::after { content: \'<img src="/_app/immutable/assets/a.png">\' }</style>',
		'<textarea><img src="/_app/immutable/assets/a.png"></textarea>',
		'<title><img src="/_app/immutable/assets/a.png"></title>',
		'<!-- <img src="/_app/immutable/assets/a.png"> -->'
	].join('');
	expect(relativize_asset_urls(html, from, to)).toBe(html);
});

test('handles whitespace around URLs and other quoting styles', () => {
	expect(
		relativize_asset_urls(
			'<img srcset="\n\t/_app/immutable/assets/a.png 1x,\n\t/_app/immutable/assets/b.png 2x\n" src=" /_app/immutable/assets/a.png">',
			from,
			to
		)
	).toBe(
		'<img srcset="\n\t../../_app/immutable/assets/a.png 1x,\n\t../../_app/immutable/assets/b.png 2x\n" src=" ../../_app/immutable/assets/a.png">'
	);
	expect(
		relativize_asset_urls(
			'<img alt="a > b" src=\'/_app/immutable/assets/a.png\'><div style=\'background: url("/_app/immutable/assets/a.png")\'></div>',
			from,
			to
		)
	).toBe(
		'<img alt="a > b" src=\'../../_app/immutable/assets/a.png\'><div style=\'background: url("../../_app/immutable/assets/a.png")\'></div>'
	);
});

test('rewrites tags that follow raw text elements', () => {
	expect(
		relativize_asset_urls(
			'<script>if (a < b) {}</script><img src="/_app/immutable/assets/a.png">',
			from,
			to
		)
	).toBe('<script>if (a < b) {}</script><img src="../../_app/immutable/assets/a.png">');
});
