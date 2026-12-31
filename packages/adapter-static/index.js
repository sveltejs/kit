import { rmSync } from 'node:fs';
import path from 'node:path';

/** @type {typeof import('./index.js').default} */
export default function (options) {
	return {
		name: '@sveltejs/adapter-static',
		async adapt(builder) {
			if (!options?.fallback && builder.config.router?.type !== 'hash') {
				const dynamic_routes = builder.routes.filter((route) => route.prerender !== true);
				if (dynamic_routes.length > 0 && options?.strict !== false) {
					const prefix = path.relative('.', builder.config.files.routes);
					const has_param_routes = builder.routes.some((route) => route.id.includes('['));

					builder.log.error(
						`\n@sveltejs/adapter-static: all routes must be fully prerenderable, but found the following routes that are dynamic:
${dynamic_routes.map((route) => `  - ${path.posix.join(prefix, route.id)}`).join('\n')}\n`
					);

					const options = [
						'set the `fallback` option — see https://svelte.dev/docs/kit/single-page-apps#usage for more info.',
						'add `export const prerender = true` to your root `+layout.js/.ts` or `+layout.server.js/.ts` file. This will try to prerender all pages.',
						'add `export const prerender = true` to any `+server.js/ts` files that are not fetched by page `load` functions.'
					];

					if (has_param_routes || JSON.stringify(builder.config.prerender.entries) !== '["*"]') {
						let option = 'adjust the `prerender.entries` config option';
						if (has_param_routes)
							option += ' (routes with parameters are not part of entry points by default)';
						options.push(option);
					}

					options.push(
						"pass `strict: false` to `adapter-static` to ignore this error. Only do this if you are sure you don't need the routes in question in your final app, as they will be unavailable. See https://github.com/sveltejs/kit/tree/main/packages/adapter-static#strict for more info."
					);

					builder.log(
						`You have the following options:${options.map((o) => `\n  - ${o}`).join('')}\n`
					);

					builder.log(
						`If this doesn't help, you may need to use a different adapter. @sveltejs/adapter-static can only be used for sites that don't need a server for dynamic rendering, and can run on just a static file server.\n`
					);

					builder.log(`See https://svelte.dev/docs/kit/page-options#prerender for more details\n`);

					const error = new Error('Encountered dynamic routes');
					error.stack = '';
					throw error;
				}
			}

			const { pages = 'build', assets = pages, fallback, error, precompress } = options ?? {};

			// `builder.root` is undefined before SvelteKit 3.6
			const root = builder.root ?? '';
			const pages_dir = path.resolve(root, pages);
			const assets_dir = path.resolve(root, assets);

			for (const dir of [assets_dir, pages_dir]) rmSync(dir, { force: true, recursive: true });

			builder.generateEnvModule();
			builder.writeClient(assets_dir);

			// `builder.movePrerendered` doesn't exist before SvelteKit 3.8
			if (builder.movePrerendered) {
				builder.movePrerendered(pages_dir);
			} else {
				builder.writePrerendered(pages_dir);
			}

			if (fallback) {
				await builder.generateFallback(path.join(pages_dir, fallback));
			}

			if (error) {
				await builder.generateErrorPage(path.join(pages_dir, error));
			}

			if (precompress) {
				builder.log.minor('Compressing assets and pages');
				if (pages === assets) {
					await builder.compress(assets_dir);
				} else {
					await Promise.all([builder.compress(assets_dir), builder.compress(pages_dir)]);
				}
			}

			if (pages === assets) {
				builder.log(`Wrote site to "${pages}"`);
			} else {
				builder.log(`Wrote pages to "${pages}" and assets to "${assets}"`);
			}
		}
	};
}
