/** @import { EnvVarConfig } from '@sveltejs/kit/env' */
/** @import { ValidatedConfig } from 'types' */
import path from 'node:path';
import { create_explicit_env_types, create_node_env_module } from '../env.js';
import { dedent, write_if_changed } from './utils.js';
import { posixify } from '../../utils/os.js';

const DOCS = '// See https://svelte.dev/docs/kit/environment-variables for more information';

/**
 * Writes ambient declarations including types reference to @sveltejs/kit,
 * and the existing environment variables in process.env to
 * $env/static/private and $env/static/public
 * @param {string | null} entry
 * @param {Record<string, EnvVarConfig<any>> | null} env_config
 * @param {string} root
 */
export function write_env(entry, env_config, root) {
	const content = [];

	const dir = path.join(root, 'node_modules/$app/types');
	const out = path.join(dir, 'env.d.ts');

	if (entry && env_config) {
		const relative = posixify(path.relative(dir, entry));
		content.push(
			`// This file is generated from ${relative}.\n${DOCS}`,
			create_explicit_env_types(env_config, relative, 'private'),
			create_explicit_env_types(env_config, relative, 'public')
		);
	} else {
		content.push(
			DOCS,
			create_explicit_env_types({}, '', 'private'),
			create_explicit_env_types({}, '', 'public')
		);
	}

	write_if_changed(out, content.join('\n\n'));
}

const PACKAGE_JSON = JSON.stringify(
	{
		name: '$app',
		private: true,
		type: 'module',
		exports: {
			// without `types: null` typescript checks these files and reports errors in them
			'./env': { types: null, default: './env/index.js' },
			'./env/private': { types: null, default: './env/private.js' },
			'./env/public': { types: null, default: './env/public.js' },
			'./tsconfig': './tsconfig.json',
			'./tsconfig/service-worker': './tsconfig/service-worker.json',
			'./types': { types: './types/index.d.ts' },
			'./*.json': './*.json'
		}
	},
	null,
	'\t'
);

/**
 * Makes `$app/env`, `$app/env/private` and `$app/env/public` importable without Vite,
 * where the `$app` alias does not apply
 * @param {ValidatedConfig} config
 * @param {string | null} entry
 * @param {Record<string, EnvVarConfig<any>> | null} variables
 * @param {string} root
 */
export function write_node_env(config, entry, variables, root) {
	const dir = path.join(root, 'node_modules/$app');
	const relative = entry && posixify(path.relative(`${dir}/env`, entry));

	write_if_changed(
		`${dir}/env/index.js`,
		dedent`
			export const browser = false;
			export const building = false;
			export const dev = false;
			export const version = ${JSON.stringify(config.version.name)};
		`
	);

	for (const type of /** @type {const} */ (['private', 'public'])) {
		write_if_changed(
			`${dir}/env/${type}.js`,
			create_node_env_module(variables ?? {}, relative, type)
		);
	}

	write_if_changed(`${dir}/package.json`, PACKAGE_JSON);
}
