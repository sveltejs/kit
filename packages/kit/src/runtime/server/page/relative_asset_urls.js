// URL attributes whose value can name an imported asset
const URL_ATTRIBUTE = /(\s(?:src|srcset|imagesrcset|href|xlink:href|poster|data|style)=")([^"]*)"/g;

/**
 * Imported assets are referenced by a root-relative URL in the server build (e.g.
 * `/_app/immutable/assets/logo.123.png`), because a module only evaluates once and cannot know
 * which page it will be rendered into. With `paths.relative`, this rewrites those URLs in the
 * rendered markup so that they are relative to the page, like the rest of the links SvelteKit adds.
 *
 * Only a URL at the start of an attribute value, at the start of a `srcset` candidate or inside
 * a CSS `url(...)` is rewritten, so text content and URLs pointing to other origins are left alone.
 * @param {string} html
 * @param {string} from the root-relative prefix, e.g. `/_app/immutable/`
 * @param {string} to the page-relative prefix, e.g. `../../_app/immutable/`
 * @returns {string}
 */
export function relativize_asset_urls(html, from, to) {
	if (!html.includes(from)) return html;

	const pattern = new RegExp(
		`(?<=^|,\\s*|url\\(\\s*(?:'|&quot;|&#39;)?)${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
		'g'
	);

	return html.replace(URL_ATTRIBUTE, (match, start, value) => {
		if (!value.includes(from)) return match;
		return `${start}${value.replace(pattern, () => to)}"`;
	});
}
