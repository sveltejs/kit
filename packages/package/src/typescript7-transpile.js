import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

/**
 * @param {import('@typescript/native/async').API} api
 * @param {typeof import('@typescript/native/async')} ts
 * @param {import('@typescript/native/async').CompilerOptions} options
 * @param {string} filename
 * @param {string} source
 * @returns {Promise<string>}
 */
export async function transpile_ts(api, ts, options, filename, source) {
	if (options.rewriteRelativeImportExtensions) {
		source = await rewrite_import_meta_glob_extensions(api, filename, source);
	}

	return (
		await api.transpileModule(source, {
			compilerOptions: {
				...options,
				// The package output is ESM, regardless of the source package's module kind.
				module: ts.ModuleKind.ESNext,
				moduleResolution: ts.ModuleResolutionKind.Bundler
			},
			fileName: filename
		})
	).outputText;
}

/**
 * @param {import('@typescript/native/async').API} api
 * @param {string} filename
 * @param {string} source
 * @returns {Promise<string>}
 */
async function rewrite_import_meta_glob_extensions(api, filename, source) {
	const require = createRequire(import.meta.url);
	const ts = /** @type {typeof import('@typescript/native/ast')} */ (
		await import(pathToFileURL(require.resolve('typescript/ast')).href)
	);
	const retained = await api.createSourceFile(filename, source);

	try {
		/** @type {Array<{ start: number, end: number, text: string }>} */
		const edits = [];

		/**
		 * @param {import('@typescript/native/ast').Node} node
		 * @returns {node is import('@typescript/native/ast').StringLiteralLikeNode}
		 */
		const is_literal = (node) =>
			ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);

		/** @param {import('@typescript/native/ast').StringLiteralLikeNode} pattern */
		const rewrite_pattern = (pattern) => {
			const path = pattern.text.startsWith('!') ? pattern.text.slice(1) : pattern.text;
			if (!(path.startsWith('./') || path.startsWith('../')) || !path.endsWith('.ts')) return;

			const start = pattern.getStart(retained.sourceFile);
			const quote = source[start];
			let text = JSON.stringify(pattern.text.slice(0, -3) + '.js').slice(1, -1);
			if (quote === "'") {
				text = text.replace(/'/g, "\\'");
			} else if (quote === '`') {
				text = text.replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
			}
			edits.push({ start, end: pattern.end, text: quote + text + quote });
		};

		/** @param {import('@typescript/native/ast').Node} node */
		const visit = (node) => {
			if (ts.isCallExpression(node) && !node.questionDotToken) {
				const expression = node.expression;
				if (
					ts.isPropertyAccessExpression(expression) &&
					!expression.questionDotToken &&
					expression.name.text === 'glob' &&
					ts.isMetaProperty(expression.expression) &&
					expression.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
					expression.expression.name.text === 'meta'
				) {
					const patterns = node.arguments[0];
					if (patterns && is_literal(patterns)) {
						rewrite_pattern(patterns);
					} else if (
						patterns &&
						ts.isArrayLiteralExpression(patterns) &&
						patterns.elements.every(is_literal)
					) {
						patterns.elements.forEach(rewrite_pattern);
					}
				}
			}
			node.forEachChild(visit);
		};

		visit(retained.sourceFile);
		for (const { start, end, text } of edits.sort((a, b) => b.start - a.start)) {
			source = source.slice(0, start) + text + source.slice(end);
		}
		return source;
	} finally {
		await retained.dispose();
	}
}
