import path from 'node:path';
import { Parser } from 'acorn';
import { tsPlugin } from '@sveltejs/acorn-typescript';
import { parse } from 'svelte/compiler';
import { walk } from 'zimmerframe';
import { posixify } from './filesystem.js';

const esnext = Parser.extend(tsPlugin());
const declarations = Parser.extend(tsPlugin({ dts: true }));

/** @param {string} filename @param {string} content */
function parse_module(filename, content) {
	if (filename.endsWith('.svelte')) {
		// Svelte strips a BOM, which would shift all our edit offsets.
		return parse(content.replace(/^\uFEFF/, ' '), { filename, modern: true });
	}

	/** @type {import('acorn').Options} */
	const options = { ecmaVersion: 'latest', sourceType: 'module', locations: true };
	if (is_declaration_file(filename)) return declarations.parse(content, options);

	// TODO: Once we upgrade to @sveltejs/acorn-typescript@2, use esnext.parse directly.
	// Prefer Acorn for JS (tsPlugin rejects trailing commas in dynamic imports),
	// but ESNext emit can preserve decorators and auto-accessors that Acorn can't parse.
	try {
		return Parser.parse(content, options);
	} catch (error) {
		if (!(error instanceof SyntaxError)) throw error;
		return esnext.parse(content, options);
	}
}

/** @param {string} filename */
export function is_declaration_file(filename) {
	return /\.d(?:\.[^./\\]+)?\.[cm]?ts$/.test(filename);
}

/**
 * @param {string} specifier
 */
function rewrite_extension(specifier) {
	return specifier.replace(/^([^?#]*)\.(m?)ts(?=[?#]|$)/, '$1.$2js');
}

/**
 * @param {string} input
 * @param {string} file Relative to the input
 * @param {string} content
 * @param {Record<string, string>} aliases
 */
export function analyse_module(input, file, content, aliases) {
	/** @type {string[]} */
	const imports = [];
	let uses_import_meta = false;
	const declaration = is_declaration_file(file);
	const entries = Object.entries(aliases).filter(([key]) => content.includes(key));
	if (declaration ? !entries.length : !/\b(?:import|from)\b/.test(content)) {
		return { code: content, imports, uses_import_meta };
	}
	entries.sort(([a], [b]) => b.length - a.length);

	const filename = path.join(input, file);
	const ast = parse_module(filename, content);

	/** @type {Array<{ start: number, end: number, text: string }>} */
	const edits = [];

	/** @param {any} node */
	function literal(node) {
		if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
		if (node?.type === 'TemplateLiteral' && !node.expressions.length)
			return node.quasis[0].value.cooked;
	}

	/** @param {any} node @param {'import' | 'type' | 'glob'} [kind] */
	function update(node, kind = 'import') {
		const value = literal(node);
		if (value == null) return;
		let resolved = value;
		if (kind !== 'glob') {
			for (const [alias, target] of entries) {
				if (alias.endsWith('/') ? !value.startsWith(alias) : value !== alias) continue;
				const relative = posixify(
					path.relative(path.dirname(filename), path.join(target, value.slice(alias.length)))
				);
				resolved = relative.startsWith('.') ? relative : './' + relative;
				break;
			}
		}
		if (!declaration && /^!?\.{1,2}\//.test(resolved)) {
			// In a glob, ? is a wildcard rather than the start of a query.
			resolved =
				kind === 'glob' ? resolved.replace(/\.(m?)ts$/, '.$1js') : rewrite_extension(resolved);
		}
		if (kind === 'import') imports.push(resolved);
		if (resolved === value) return;

		const quote = content[node.start];
		let text = JSON.stringify(resolved).slice(1, -1);
		if (quote === "'") text = text.replace(/'/g, "\\'");
		if (quote === '`') text = text.replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
		edits.push({ start: node.start + 1, end: node.end - 1, text });
	}

	/** @param {any} node */
	function static_import(node) {
		const type_only =
			node.importKind === 'type' ||
			node.exportKind === 'type' ||
			(node.specifiers?.length &&
				node.specifiers.every(
					(/** @type {any} */ s) => s.importKind === 'type' || s.exportKind === 'type'
				));
		update(node.source, type_only ? 'type' : 'import');
	}

	// Validate the same specifiers we publish, not lookalikes in comments or markup.
	walk(/** @type {any} */ (ast), null, {
		ImportDeclaration: static_import,
		ExportAllDeclaration: static_import,
		ExportNamedDeclaration(node, { next }) {
			if (node.source) static_import(node);
			else next();
		},
		ImportExpression({ source }, { next }) {
			if (!declaration && source.type === 'TemplateLiteral' && source.expressions.length) {
				// Keep the template intact so Vite can discover the possible imports.
				if (/^\.{1,2}\//.test(source.quasis[0].value.raw)) {
					const { start, end, value } = source.quasis.at(-1);
					const text = rewrite_extension(value.raw);
					if (text !== value.raw) edits.push({ start, end, text });
				}
			} else {
				update(source);
			}
			next();
		},
		TSImportType(node, { next }) {
			update(node.argument, 'type');
			next();
		},
		MemberExpression(node, { next }) {
			if (
				node.object.type === 'MetaProperty' &&
				node.object.meta.name === 'import' &&
				(node.computed ? literal(node.property) : node.property.name) === 'env'
			)
				uses_import_meta = true;
			next();
		},
		CallExpression(node, { next }) {
			const callee = node.callee;
			if (
				!declaration &&
				!node.optional &&
				!callee.optional &&
				!callee.computed &&
				callee.property?.name === 'glob' &&
				callee.object?.type === 'MetaProperty' &&
				callee.object.meta.name === 'import'
			) {
				const first = node.arguments[0];
				const patterns = first?.type === 'ArrayExpression' ? first.elements : [first];
				if (patterns.every((/** @type {any} */ pattern) => literal(pattern) != null)) {
					for (const pattern of patterns) update(pattern, 'glob');
				}
			}
			next();
		}
	});
	let code = '';
	let offset = 0;
	for (const { start, end, text } of edits.sort((a, b) => a.start - b.start)) {
		code += content.slice(offset, start) + text;
		offset = end;
	}
	return { code: code + content.slice(offset), imports, uses_import_meta };
}
