import { beforeEach, expect, test } from 'vitest';
import { fix_relative_asset_urls, resolve_relative_srcset } from './utils.js';

beforeEach(() => {
	document.body.innerHTML = '';
	history.replaceState(null, '', '/nested/page');
});

test('resolve_relative_srcset resolves page-relative candidates and preserves others', () => {
	const origin = location.origin;

	expect(resolve_relative_srcset('/already/root.png 1x, https://example.com/a.png 2x')).toBeNull();
	expect(resolve_relative_srcset('data:image/png;base64,iVBORw0KGgo= 1x')).toBeNull();
	expect(resolve_relative_srcset('//cdn.example.com/img.png 1x')).toBeNull();

	expect(resolve_relative_srcset('./wide.svg 1x, ../other.svg 2x')).toBe(
		`${origin}/nested/wide.svg 1x, ${origin}/other.svg 2x`
	);

	expect(
		resolve_relative_srcset('https://cdn.example.com/c_fit,w_400/a.jpg 400w, ./b.png 800w')
	).toBe(`https://cdn.example.com/c_fit,w_400/a.jpg 400w, ${origin}/nested/b.png 800w`);

	expect(resolve_relative_srcset('data:image/png;base64,iVBORw0KGgo= 1x, ../b.png 2x')).toBe(
		`data:image/png;base64,iVBORw0KGgo= 1x, ${origin}/b.png 2x`
	);

	expect(resolve_relative_srcset('./a.png, ./b.png')).toBe(
		`${origin}/nested/a.png, ${origin}/nested/b.png`
	);
});

test('fix_relative_asset_urls rewrites only page-relative src and srcset on img and source', () => {
	const origin = location.origin;

	document.body.innerHTML = `
		<picture>
			<source media="(min-width: 800px)" srcset="../wide.svg" />
			<img src="../narrow.svg" alt="" />
		</picture>
		<img id="root" src="/root.png" srcset="/root-1x.png 1x, /root-2x.png 2x" alt="" />
		<img id="data" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="" />
	`;

	fix_relative_asset_urls();

	const source = document.querySelector('source');
	const imgs = document.querySelectorAll('img');
	expect(source?.getAttribute('srcset')).toBe(`${origin}/wide.svg`);
	expect(imgs[0].getAttribute('src')).toBe(`${origin}/narrow.svg`);
	expect(imgs[1].getAttribute('src')).toBe('/root.png');
	expect(imgs[1].getAttribute('srcset')).toBe('/root-1x.png 1x, /root-2x.png 2x');
	expect(imgs[2].getAttribute('src')).toBe('data:image/gif;base64,R0lGODlhAQABAAAAACw=');
});

test('fix_relative_asset_urls resolves against explicit base after popstate URL change', () => {
	const origin = location.origin;
	const outgoing_url = new URL('/paths/relative-assets', origin);

	document.body.innerHTML = `
		<picture>
			<source media="(min-width: 800px)" srcset="../favicon.png" />
			<img src="../test.ico" alt="" />
		</picture>
	`;

	// Simulate popstate having moved location to a deeper route before stabilization ran
	history.replaceState(null, '', '/paths/relative-assets/nested/deep');
	fix_relative_asset_urls(outgoing_url);

	expect(document.querySelector('source')?.getAttribute('srcset')).toBe(`${origin}/favicon.png`);
	expect(document.querySelector('img')?.getAttribute('src')).toBe(`${origin}/test.ico`);
});

test('fix_relative_asset_urls honors <base href> over explicit popstate base', () => {
	const origin = location.origin;
	const outgoing_url = new URL('/paths/relative-assets', origin);

	const base = document.createElement('base');
	base.href = `${origin}/custom-base/`;
	document.head.appendChild(base);

	try {
		document.body.innerHTML = `<img src="logo.png" alt="" />`;
		history.replaceState(null, '', '/paths/relative-assets/nested/deep');
		fix_relative_asset_urls(outgoing_url);

		expect(document.querySelector('img')?.getAttribute('src')).toBe(
			`${origin}/custom-base/logo.png`
		);
	} finally {
		base.remove();
	}
});
