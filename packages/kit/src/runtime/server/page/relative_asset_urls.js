// a comment, or a start tag with its attributes (quoted values may contain `>`)
const TAG = /<!--[\s\S]*?-->|<([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;

// one attribute and its (optional) value, walked left to right so values are never mistaken for attributes
const ATTRIBUTE = /(\s+)([^\s"'>/=]+)(?:(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

// attributes whose value can name an imported asset
const URL_ATTRIBUTES = new Set([
	'src',
	'srcset',
	'imagesrcset',
	'href',
	'xlink:href',
	'poster',
	'data',
	'style'
]);

// elements whose content is not markup
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);

/**
 * Imported assets are referenced by a root-relative URL in the server build (e.g.
 * `/_app/immutable/assets/logo.123.png`), because a module only evaluates once and cannot know
 * which page it will be rendered into. With `paths.relative`, this rewrites those URLs in the
 * rendered markup so that they are relative to the page, like the rest of the links SvelteKit adds.
 *
 * Only attributes of actual tags are looked at (not text, comments, or the content of elements like
 * `<script>`), and only a URL at the start of the value, at the start of a `srcset` candidate or
 * inside a CSS `url(...)` is rewritten, so URLs pointing to other origins are left alone.
 * @param {string} html
 * @param {string} from the root-relative prefix, e.g. `/_app/immutable/`
 * @param {string} to the page-relative prefix, e.g. `../../_app/immutable/`
 * @returns {string}
 */
export function relativize_asset_urls(html, from, to) {
	if (!html.includes(from)) return html;

	const url = new RegExp(
		`(?<=^\\s*|,\\s*|url\\(\\s*(?:'|"|&quot;|&#39;)?)${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
		'g'
	);

	/** @param {string} attributes */
	const rewrite = (attributes) =>
		attributes.replace(
			ATTRIBUTE,
			(match, space, name, equals, double_quoted, single_quoted, unquoted) => {
				const value = double_quoted ?? single_quoted ?? unquoted;
				if (value === undefined || !value.includes(from)) return match;
				if (!URL_ATTRIBUTES.has(name.toLowerCase())) return match;

				const quote = double_quoted !== undefined ? '"' : single_quoted !== undefined ? "'" : '';
				return `${space}${name}${equals}${quote}${value.replace(url, () => to)}${quote}`;
			}
		);

	const lowercase = html.toLowerCase();
	let result = '';
	let last = 0;
	let match;

	TAG.lastIndex = 0;
	while ((match = TAG.exec(html))) {
		const [, name, attributes] = match;
		if (name === undefined) continue; // comment

		const start = match.index + 1 + name.length;
		result += html.slice(last, start) + rewrite(attributes) + '>';
		last = TAG.lastIndex;

		if (RAW_TEXT.has(name.toLowerCase())) {
			// skip to the closing tag, the content can contain anything
			const close = lowercase.indexOf(`</${name.toLowerCase()}`, last);
			TAG.lastIndex = close === -1 ? html.length : close;
		}
	}

	return result + html.slice(last);
}
