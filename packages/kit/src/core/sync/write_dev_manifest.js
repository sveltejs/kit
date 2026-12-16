/** @import { DevManifestData, ValidatedConfig } from 'types' */
import path from 'node:path';
import { uneval } from 'devalue';
import { posixify } from '../../utils/os.js';
import { resolve_entry } from '../../utils/filesystem.js';
import { write_if_changed } from './utils.js';

/**
 * @param {ValidatedConfig} config
 * @param {DevManifestData} data
 * @param {string} root
 * @param {string} assets
 * @param {boolean} vite_devtools
 */
export function write_dev_manifest(config, data, root, assets, vite_devtools) {
	const instrumentation = resolve_entry(
		path.join(config.files.src, 'instrumentation.server'),
		config.moduleExtensions
	);
	const generated = {
		data: {
			...data,
			nodes: data.nodes.map(({ component, universal, server, page_options }) => ({
				component,
				universal,
				server,
				page_options
			})),
			routes: data.routes.map(({ id, pattern, params, page, endpoint }) => ({
				id,
				pattern,
				params,
				page,
				endpoint: endpoint && { file: endpoint.file }
			}))
		},
		root: posixify(root),
		assets,
		instrumentation: instrumentation && posixify(path.relative(root, instrumentation)),
		vite_devtools
	};
	const file = path.join(config.outDir, 'generated/dev/manifest-data.js');
	write_if_changed(file, `export default ${uneval(generated)};\n`);
	return posixify(file);
}
