import { beforeEach, describe, expect, test, vi } from 'vitest';
import { normalize_resource_urls } from './utils.js';

beforeEach(() => {
	document.body.innerHTML = '';
	history.replaceState(null, '', '/base/a/b');
});

describe('normalize_resource_urls', () => {
	test.each([
		['./small.png 400w, ../large.png 800w', '/base/a/small.png 400w, /base/large.png 800w'],
		['small.png, large.png 2x', '/base/a/small.png, /base/a/large.png 2x'],
		['small.png 1x,large.png 2x', '/base/a/small.png 1x,/base/a/large.png 2x'],
		['a,b.png 1x, ./c.png 2x', '/base/a/a,b.png 1x, /base/a/c.png 2x'],
		[
			'data:image/png;base64,AAAA, ./large.png 2x',
			'data:image/png;base64,AAAA, /base/a/large.png 2x'
		],
		[
			'data:image/svg+xml,%3Csvg%3E,%3C/svg%3E 1x, ../large.png 2x',
			'data:image/svg+xml,%3Csvg%3E,%3C/svg%3E 1x, /base/large.png 2x'
		],
		[
			' \t./small.png\n400w,\f../large.png\r800w ',
			' \t/base/a/small.png\n400w,\f/base/large.png\r800w '
		],
		[
			'small.png (invalid, descriptor),large.png 2x',
			'/base/a/small.png (invalid, descriptor),/base/a/large.png 2x'
		],
		['\u00a0small.png 1x', '/base/a/%C2%A0small.png 1x'],
		[
			'/root.png 1x, //cdn.example.com/large.png 2x',
			'/root.png 1x, //cdn.example.com/large.png 2x'
		],
		[
			'https://cdn.example.com/a.png 1x, blob:example 2x',
			'https://cdn.example.com/a.png 1x, blob:example 2x'
		],
		['http://[invalid 1x', 'http://[invalid 1x'],
		[
			String.raw`\\[invalid/image.png 1x, ./large.png 2x`,
			String.raw`\\[invalid/image.png 1x, /base/a/large.png 2x`
		],
		['', ''],
		[' , \t,,', ' , \t,,']
	])('resolves srcset URLs without changing descriptors or delimiters: %j', (input, expected) => {
		const source = document.createElement('source');
		source.setAttribute('srcset', input);
		document.body.append(source);

		normalize_resource_urls(document.body);

		const origin = location.origin;
		expect(source.getAttribute('srcset')).toBe(expected.replace(/\/base\//g, `${origin}/base/`));
	});

	test.each([String.raw`\\[invalid/image.png`, 'ht\ntp://[invalid/image.png'])(
		'leaves invalid src URLs unchanged without preventing other URLs from resolving: %j',
		(src) => {
			const invalid = document.createElement('img');
			invalid.setAttribute('src', src);
			const valid = document.createElement('img');
			valid.setAttribute('src', './image.png');
			document.body.append(invalid, valid);

			normalize_resource_urls(document.body);

			expect(invalid.getAttribute('src')).toBe(src);
			expect(valid.getAttribute('src')).toBe(`${location.origin}/base/a/image.png`);
		}
	);

	test('resolves image and track URLs, but not media source src or absent attributes', () => {
		document.body.innerHTML = `
			<img src="../image.png" srcset="./image.png 2x">
			<img><img src=""><img src=" /root.png "><img src="https://cdn.example.com/a.png">
			<video><source src="./video.mp4"><track src="../captions.vtt"></video>`;

		normalize_resource_urls(document.body);

		const images = document.querySelectorAll('img');
		expect(images[0].getAttribute('src')).toBe(`${location.origin}/base/image.png`);
		expect(images[0].getAttribute('srcset')).toBe(`${location.origin}/base/a/image.png 2x`);
		expect(images[1].hasAttribute('src')).toBe(false);
		expect(images[1].hasAttribute('srcset')).toBe(false);
		expect(images[2].getAttribute('src')).toBe('');
		expect(images[3].getAttribute('src')).toBe(' /root.png ');
		expect(images[4].getAttribute('src')).toBe('https://cdn.example.com/a.png');
		expect(document.querySelector('source')?.getAttribute('src')).toBe('./video.mp4');
		expect(document.querySelector('track')?.getAttribute('src')).toBe(
			`${location.origin}/base/captions.vtt`
		);
	});

	test('only updates changed attributes, within the app container, with srcset before src', () => {
		document.body.innerHTML =
			'<img src="./outside.png"><main><img src="./image.png" srcset="./image.png 2x"></main>';
		const container = /** @type {HTMLElement} */ (document.querySelector('main'));
		const spy = vi.spyOn(Element.prototype, 'setAttribute');

		normalize_resource_urls(container);
		expect(spy.mock.calls.map(([name]) => name)).toEqual(['srcset', 'src']);
		expect(document.querySelector('img')?.getAttribute('src')).toBe('./outside.png');

		spy.mockClear();
		normalize_resource_urls(container);
		expect(spy).not.toHaveBeenCalled();
		spy.mockRestore();
	});
});
