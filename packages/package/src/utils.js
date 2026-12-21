import path from 'node:path';
import { Parser } from 'acorn';
import { tsPlugin } from '@sveltejs/acorn-typescript';
import { parse } from 'svelte/compiler';
import { walk } from 'zimmerframe';
import { posixify } from './filesystem.js';

const declarations = Parser.extend(tsPlugin({ dts: true }));

/** @param {string} filename */
export function is_declaration_file(filename) {
	return /\.d(?:\.[^./\\]+)?\.[cm]?ts$/.test(filename);
}

/**
 * @param {string} input
 * @param {string} file Relative to the input
 * @param {string} content
 * @param {Record<string, string>} aliases
 * @param {boolean} [rewrite]
 */
export function resolve_aliases(input, file, content, aliases, rewrite = false) {
	const entries = Object.entries(aliases).filter(([key]) => content.includes(key));
	if (!entries.length && !(rewrite && /\.m?ts\b|glob/.test(content))) return content;
	entries.sort(([a], [b]) => b.length - a.length);

	const filename = path.join(input, file);
	const parser = is_declaration_file(file) ? declarations : Parser;
	const ast = file.endsWith('.svelte')
		? parse(content, { filename, modern: true })
		: parser.parse(content, { ecmaVersion: 'latest', sourceType: 'module', locations: true });

	/** @type {Array<{ start: number, end: number, text: string }>} */
	const edits = [];

	/** @param {any} node */
	function literal(node) {
		if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
		if (node?.type === 'TemplateLiteral' && !node.expressions.length)
			return node.quasis[0].value.cooked;
	}

	/** @param {any} node @param {boolean} [glob] */
	function update(node, glob = false) {
		const value = literal(node);
		if (value == null) return;
		let resolved = value;
		if (!glob) {
			for (const [alias, target] of entries) {
				if (alias.endsWith('/') ? !value.startsWith(alias) : value !== alias) continue;
				const relative = posixify(
					path.relative(path.dirname(filename), path.join(target, value.slice(alias.length)))
				);
				resolved = relative.startsWith('.') ? relative : './' + relative;
				break;
			}
		}
		if (rewrite && /^!?\.{1,2}\//.test(resolved)) resolved = resolved.replace(/\.(m?)ts$/, '.$1js');
		if (resolved === value) return;

		const quote = content[node.start];
		let text = JSON.stringify(resolved).slice(1, -1);
		if (quote === "'") text = text.replace(/'/g, "\\'");
		if (quote === '`') text = text.replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
		edits.push({ start: node.start + 1, end: node.end - 1, text });
	}

	// Svelte and Acorn both produce ESTree. Only edit module specifiers, never
	// lookalike text in comments, string literals or the component template.
	walk(/** @type {any} */ (ast), null, {
		ImportDeclaration(node) {
			update(node.source);
		},
		ExportAllDeclaration(node) {
			update(node.source);
		},
		ExportNamedDeclaration(node, { next }) {
			if (node.source) update(node.source);
			else next();
		},
		ImportExpression(node, { next }) {
			update(node.source);
			next();
		},
		TSImportType(node, { next }) {
			update(node.argument);
			next();
		},
		CallExpression(node, { next }) {
			const callee = node.callee;
			if (
				rewrite &&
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
					for (const pattern of patterns) update(pattern, true);
				}
			}
			next();
		}
	});
	for (const { start, end, text } of edits.sort((a, b) => b.start - a.start)) {
		content = content.slice(0, start) + text + content.slice(end);
	}
	return content;
}
