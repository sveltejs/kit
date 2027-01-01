import { decode_uri } from '../../utils/url.js';
import { decode } from './entities.js';

// a comment, a doctype or other markup that browsers ignore, a template end tag, or the start of an opening tag
const MARKUP =
	/<!--(?:-?>|[^]*?(?:--!?>|$))|<!\[CDATA\[[^]*?(?:]]>|$)|<[!?][^>]*|<\/(template)(?=[\t\n\f\r />])|<([a-z][^\t\n\f\r />]*)/gi;

const ATTRIBUTE =
	/[\t\n\f\r /]*([^\t\n\f\r />][^\t\n\f\r />=]*)(?:[\t\n\f\r ]*=[\t\n\f\r ]*(?:"([^"]*)(?:"|$)|'([^']*)(?:'|$)|([^\t\n\f\r >]*)))?/y;

// commas can appear inside a URL, but not at either end of it
const SRCSET_URL = /([^\t\n\f\r ,](?:[^\t\n\f\r ]*[^\t\n\f\r ,])?)(?:[\t\n\f\r ][^,]*)?/g;

// browsers ignore leading whitespace, and treat `\` like `/`
const PROTOCOL_RELATIVE = /^[\t\n\f\r ]*[\\/]{2}/;

const SELF_CLOSING = /[\t\n\f\r /]*\/>/y;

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
	'shadowrootmode',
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
 * Resolves a link like a browser would. Returns `undefined` if it doesn't lead to our origin,
 * or `null` if it can't be parsed or decoded
 * @param {string} href
 * @param {URL} base
 * @param {string} [origin]
 */
export function resolve_link(href, base, origin = base.origin) {
	// even if the host is ours, these are often assets that are not part of the app
	if (PROTOCOL_RELATIVE.test(href)) return;

	const url = URL.parse(href, base);
	if (!url) return null;

	if (!url.href.startsWith(origin + '/') || url.pathname.startsWith('//')) return;

	try {
		decodeURI(url.pathname);
		return url;
	} catch {
		return null;
	}
}

/**
 * Finds the ids in a page, and its links to pages and assets with the same origin
 * @param {string} html
 * @param {URL} page
 */
export function crawl(html, page) {
	/** @type {URL | undefined} */
	let base;

	/** @type {string[]} */
	const ids = [];

	/** @type {URL[]} */
	const links = [];

	/** @type {string[]} */
	const invalid = [];

	/** @param {string} href */
	const push_href = (href) => {
		const url = resolve_link(href, base ?? page, page.origin);

		if (url) {
			links.push(url);
		} else if (url === null) {
			invalid.push(href);
		}
	};

	/** @type {RegExpExecArray | null} */
	let match;

	let template_depth = 0;
	MARKUP.lastIndex = 0;

	while ((match = MARKUP.exec(html))) {
		if (match[1]) {
			if (template_depth) template_depth--;
			continue;
		}
		if (!match[2]) continue;

		const tag = match[2].toLowerCase();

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

		SELF_CLOSING.lastIndex = end;

		// these can only be self-closing inside an `<svg>`
		if (raw_text_end && !SELF_CLOSING.test(html)) {
			raw_text_end.lastIndex = end;
			end = /** @type {RegExpExecArray} */ (raw_text_end.exec(html)).index;
		}

		MARKUP.lastIndex = end;

		// Declarative shadow roots render their contents without the template itself.
		// Inside an inert template, count every nested template to match closing tags.
		if (tag === 'template') {
			if (!template_depth && /^(?:open|closed)$/i.test(attributes.shadowrootmode ?? '')) continue;
			if (++template_depth > 1) continue;
		} else if (template_depth || tag === 'script' || tag === 'style') continue;

		const { href, id, name, property, rel, src, srcset, content } = attributes;

		if (tag === 'base') {
			// browsers use the first `<base>` with an `href`, even if it is empty or invalid
			if (href !== undefined && !base) {
				const url = URL.parse(href, page);
				if (!url) invalid.push(href);
				base = url ?? page;
			}
		} else if (href && (!rel || !/\bexternal\b/i.test(rel))) {
			push_href(href);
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

	return { ids, links, invalid };
}
