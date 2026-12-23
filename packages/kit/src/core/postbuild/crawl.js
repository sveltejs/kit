import { resolve, decode_uri } from '../../utils/url.js';
import { decode } from './entities.js';

// a comment, a doctype or other markup that browsers ignore, or the start of an opening tag
const MARKUP = /<!--(?:-?>|[^]*?(?:--!?>|$))|<[!?][^>]*|<([a-z][^\t\n\f\r />]*)/gi;

const ATTRIBUTE =
	/[\t\n\f\r /]*([^\t\n\f\r />][^\t\n\f\r />=]*)(?:[\t\n\f\r ]*=[\t\n\f\r ]*(?:"([^"]*)(?:"|$)|'([^']*)(?:'|$)|([^\t\n\f\r >]*)))?/y;

// commas can appear inside a URL, but not at either end of it
const SRCSET_URL = /([^\s,](?:\S*[^\s,])?)(?:\s[^,]*)?/g;

/** Elements that contain text rather than markup, and what ends them */
const RAW_TEXT = new Map(
	['iframe', 'script', 'style', 'textarea', 'title'].map((tag) => [
		tag,
		new RegExp(`</${tag}[\\t\\n\\f\\r />]|$`, 'gi')
	])
);

const CRAWLED_ATTRS = new Set([
	'content',
	'href',
	'id',
	'name',
	'property',
	'rel',
	'src',
	'srcset'
]);

const CRAWLABLE_META_NAME_ATTRS = new Set([
	'og:url',
	'og:image',
	'og:image:url',
	'og:image:secure_url',
	'og:video',
	'og:video:url',
	'og:video:secure_url',
	'og:audio',
	'og:audio:url',
	'og:audio:secure_url',
	'twitter:image'
]);

/**
 * @param {string} html
 * @param {string} base
 */
export function crawl(html, base) {
	/** @type {string[]} */
	const ids = [];

	/** @type {string[]} */
	const hrefs = [];

	/** @type {string[]} */
	const invalid = [];

	/** @param {string} url */
	const push_href = (url) => {
		try {
			hrefs.push(resolve(base, url));
		} catch {
			invalid.push(url);
		}
	};

	/** @type {RegExpExecArray | null} */
	let match;

	MARKUP.lastIndex = 0;

	while ((match = MARKUP.exec(html))) {
		if (!match[1]) continue;

		const tag = match[1].toLowerCase();

		/** @type {Record<string, string>} */
		const attributes = {};

		let end = (ATTRIBUTE.lastIndex = MARKUP.lastIndex);

		while ((match = ATTRIBUTE.exec(html))) {
			end = ATTRIBUTE.lastIndex;

			const name = match[1].toLowerCase();

			// if an attribute is repeated, browsers use the first one
			if (CRAWLED_ATTRS.has(name)) {
				attributes[name] ??= decode(match[2] ?? match[3] ?? match[4] ?? '');
			}
		}

		const raw_text_end = RAW_TEXT.get(tag);

		if (raw_text_end) {
			raw_text_end.lastIndex = end;
			end = /** @type {RegExpExecArray} */ (raw_text_end.exec(html)).index;
		}

		MARKUP.lastIndex = end;

		if (tag === 'script' || tag === 'style') continue;

		const { href, id, name, property, rel, src, srcset, content } = attributes;

		if (href) {
			if (tag === 'base') {
				try {
					base = resolve(base, href);
				} catch {
					invalid.push(href);
				}
			} else if (!rel || !/\bexternal\b/i.test(rel)) {
				push_href(href);
			}
		}

		if (id) {
			ids.push(decode_uri(id));
		}

		if (name && tag === 'a') {
			ids.push(decode_uri(name));
		}

		if (src) {
			push_href(src);
		}

		if (srcset) {
			for (const [, url] of srcset.matchAll(SRCSET_URL)) {
				push_href(url);
			}
		}

		if (tag === 'meta' && content) {
			const attr = name ?? property;

			if (attr && CRAWLABLE_META_NAME_ATTRS.has(attr)) {
				push_href(content);
			}
		}
	}

	return { ids, hrefs, invalid };
}
