import fs from 'node:fs/promises';
import path from 'node:path';
import * as compiler from 'svelte/compiler';
import { expect, it, vi } from 'vitest';
import { image_plugin, parse_object } from '../src/vite-plugin.js';

const resolve = /** @param {string} file */ (file) => path.resolve(import.meta.dirname, file);

/**
 * @param {string} source
 * @param {{ create_plugin?: typeof image_plugin, compilerOptions?: compiler.CompileOptions }} [options]
 */
async function transform_image(source, { create_plugin = image_plugin, compilerOptions } = {}) {
	const filename = 'Input.svelte';
	const vite_plugin = create_plugin({
		name: 'vite-imagetools-mock',
		load(id) {
			if (id.includes('dev')) {
				return 'export default {sources:{avif:"/1 1440w, /2 960w",webp:"/3 1440w, /4 960w",png:"5 1440w, /6 960w"},img:{src:"/7",w:1440,h:1440}};';
			} else if (id.includes('prod')) {
				return 'export default {sources:{avif:"__VITE_ASSET__2AM7_y_a__ 1440w, __VITE_ASSET__2AM7_y_b__ 960w",webp:"__VITE_ASSET__2AM7_y_c__ 1440w, __VITE_ASSET__2AM7_y_d__ 960w",png:"__VITE_ASSET__2AM7_y_e__ 1440w, __VITE_ASSET__2AM7_y_f__ 960w"},img:{src:"__VITE_ASSET__2AM7_y_g__",w:1440,h:1440}};';
			}
			throw new Error(`unrecognized id ${id}`);
		}
	});
	if (compilerOptions) {
		const api = { options: { compilerOptions }, filter: { id: { exclude: [] } } };
		// @ts-expect-error minimal mock of the Vite config and Svelte plugin API
		vite_plugin.configResolved({ plugins: [{ name: 'vite-plugin-svelte:config', api }] });
	}
	const plugin_context = /** @type {import('vite').Rollup.TransformPluginContext} */ (
		/** @type {unknown} */ ({
			// @ts-ignore
			resolve(url) {
				return { id: url };
			}
		})
	);
	const transform =
		/** @type {(this: import('vite').Rollup.TransformPluginContext, code: string, id: string, options?: {ssr?: boolean;}) => Promise<import('vite').Rollup.TransformResult>} */ (
			// @ts-expect-error fails until vite is updated
			vite_plugin.transform.handler
		);
	const transformed = await transform.call(plugin_context, source, filename);
	if (!transformed) throw new Error('transform unexpectedly returned no results');
	if (typeof transformed === 'string') throw new Error('transform did not return a sourcemap');
	if (!transformed.code) throw new Error('transform did not return any code');
	return transformed.code.toString();
}

const runes_component =
	'<script>let i = $state(0);</script><enhanced:img src={images[i]} alt="" />';

/** @param {string} code */
function expect_no_deprecation_warning(code) {
	for (const generate of /** @type {const} */ (['client', 'server'])) {
		const { warnings } = compiler.compile(code, { generate });
		expect(warnings.map((warning) => warning.code)).not.toContain('const_tag_deprecated');
	}
}

it('generates a declaration tag in runes mode', async () => {
	const code = await transform_image(runes_component);
	expect(code).toContain('{const __img = $derived(images[i])}');
	expect_no_deprecation_warning(code);
});

it('applies a preceding svelte-ignore comment to the generated picture', async () => {
	const code = await transform_image(
		'<script>let i = $state(0);</script><!-- svelte-ignore a11y_missing_attribute --><enhanced:img src={images[i]} />'
	);
	const { warnings } = compiler.compile(code, {});
	expect(warnings.map((warning) => warning.code)).not.toContain('a11y_missing_attribute');
});

it('generates a const tag for Svelte versions without declaration tags', async () => {
	vi.resetModules();
	vi.doMock('svelte/compiler', () => ({ ...compiler, VERSION: '5.55.0' }));
	try {
		const { image_plugin } = await import('../src/vite-plugin.js');
		const code = await transform_image(runes_component, { create_plugin: image_plugin });
		expect(code).toContain('{@const __img = images[i]}');
		expect(code).not.toContain('svelte-ignore');
	} finally {
		vi.doUnmock('svelte/compiler');
	}
});

it('generates an ignored const tag when `$derived` could be a store', async () => {
	const code = await transform_image(
		`<script>import { derived } from 'svelte/store'; let i = $state(0);</script><enhanced:img src={images[i]} alt="" />`
	);
	expect(code).toContain('{@const __img = images[i]}');
	expect_no_deprecation_warning(code);
});

it.each(['<script>export let i;</script>', '<svelte:options runes={false} />'])(
	'preserves legacy mode with %s',
	async (source) => {
		const code = await transform_image(`${source}<enhanced:img src={images[i]} alt="" />`);
		expect(code).toContain('{@const __img = images[i]}');
		expect(compiler.compile(code, {}).metadata.runes).toBe(false);
	}
);

it('detects runes mode in async components using the resolved compiler options', async () => {
	const compilerOptions = { experimental: { async: true } };
	const code = await transform_image('<enhanced:img src={await get_image()} alt="" />', {
		compilerOptions
	});
	expect(code).toContain('{const __img = $derived(await get_image())}');
	expect(compiler.compile(code, compilerOptions).metadata.runes).toBe(true);
});

it('Image preprocess snapshot test', async () => {
	const filename = 'Input.svelte';
	const transformed_code = await transform_image(await fs.readFile(resolve(filename), 'utf-8'));

	expect(transformed_code.match(/get_image\(i\)/g)).toHaveLength(1);
	expect(transformed_code.match(/get_image\(j\)/g)).toHaveLength(1);
	expect(transformed_code).toContain('{@const __img_1 = get_image(i)}');
	expect(transformed_code).toContain('{@const __img_2 = get_image(j)}');
	expect(transformed_code).toContain('{@const __img_3 = foo ? manual_image1 : manual_image2}');
	expect(transformed_code).not.toMatch(/{@const __img(?:_\d+)? = src}/);
	expect(transformed_code).not.toMatch(/{@const __img(?:_\d+)? = image}/);
	expect(transformed_code).not.toMatch(/{@const __img(?:_\d+)? = object\.image}/);
	expect(transformed_code).not.toContain('NaN');
	expect(() => compiler.compile(transformed_code, { filename })).not.toThrow();

	// Make imports readable
	const output = transformed_code
		.replace(/import/g, '\n\timport')
		.replaceAll('{#if \n', '{#if\n')
		.replace(/^[\t ]+$/gm, '');

	await expect(output).toMatchFileSnapshot('./Output.svelte');
});

it('parses a minimized object', () => {
	const parsed = parse_object(
		'{sources:{avif:"/@imagetools/aa851ecbdef6d98bef38810ea9212d3d4cd9712c 1440w, /@imagetools/f5bc22df4071ea198fea2206d55b7bf5f5fc83e6 960w",webp:"/@imagetools/e8afd7da22a03ee0ae914cbfac6c714bded6daaf 1440w, /@imagetools/a5a1cd19d9fdd0754c3dc5122798c31ad3586041 960w",png:"/@imagetools/216a9a139bef55f2d6d70f91bcffe8584152136b 1440w, /@imagetools/e060ca6e665a6e50a24d00e3a7be2a7c96fdeb64 960w"},img:{src:"/@imagetools/216a9a139bef55f2d6d70f91bcffe8584152136b",w:1440,h:1440}}'
	);
	expect(parsed).toBeDefined();
});

it('parses a non-minimized object', () => {
	const parsed = parse_object(
		`{
			sources: {
				avif: "__VITE_ASSET__f63692be__ 1440w, __VITE_ASSET__7c12aaf8__ 960w",
				webp: "__VITE_ASSET__60e1d553__ 1440w, __VITE_ASSET__d0e3c982__ 960w",
				png: "__VITE_ASSET__ac99f329__ 1440w, __VITE_ASSET__33d52b23__ 960w"
			},
			img: {
				src: "__VITE_ASSET__ac99f329__",
				w: 1440,
				h: 1440
			}
		}`
	);
	expect(parsed).toBeDefined();
});
