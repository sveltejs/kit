/**
 * Finds all the assets that are imported by server files associated with `routes`,
 * as well as by remote functions, param matchers and hooks
 * @param {import('types').BuildData} build_data
 * @param {import('types').RouteData[]} routes
 * @param {import('types').RemoteChunk[]} remotes
 */
export function find_server_assets(build_data, routes, remotes) {
	/**
	 * All nodes actually used in the routes definition (prerendered routes are omitted).
	 * Root layout/error is always included as they are needed for 404 and root errors.
	 * @type {Set<any>}
	 */
	const used_nodes = new Set([0, 1]);

	/**
	 * The ids of the chunks to visit, starting with the entries
	 * @type {Set<string>}
	 */
	const chunk_ids = new Set();

	for (const route of routes) {
		if (route.page) {
			for (const i of route.page.layouts) used_nodes.add(i);
			for (const i of route.page.errors) used_nodes.add(i);
			used_nodes.add(route.page.leaf);
		}

		if (route.endpoint) {
			chunk_ids.add(route.endpoint.file);
		}
	}

	for (const n of used_nodes) {
		const node = build_data.manifest_data.nodes[n];
		if (node?.universal) chunk_ids.add(node.universal);
		if (node?.server) chunk_ids.add(node.server);
	}

	if (remotes.length > 0) {
		/** @type {Map<string, string>} */
		const ids = new Map();
		for (const [id, chunk] of Object.entries(build_data.server_manifest)) {
			ids.set(chunk.file, id);
		}

		for (const remote of remotes) {
			const id = ids.get(`chunks/remote-${remote.hash}.js`);
			if (id) chunk_ids.add(id);
		}
	}

	if (build_data.manifest_data.params) {
		chunk_ids.add(build_data.manifest_data.params);
	}

	if (build_data.manifest_data.hooks.server) {
		chunk_ids.add(build_data.manifest_data.hooks.server);
	}

	if (build_data.manifest_data.hooks.universal) {
		chunk_ids.add(build_data.manifest_data.hooks.universal);
	}

	/** @type {Set<string>} */
	const server_assets = new Set();

	// ids that are added during the loop are visited too, so this reaches every chunk once
	for (const id of chunk_ids) {
		const chunk = build_data.server_manifest[id];
		// hooks and params that were added in watch mode may not be part of the build yet
		if (!chunk) continue;

		chunk.assets?.forEach((asset) => server_assets.add(asset));
		chunk.imports?.forEach((id) => chunk_ids.add(id));
		// follow dynamic imports too, since server code can `read` assets it imports lazily
		chunk.dynamicImports?.forEach((id) => chunk_ids.add(id));
	}

	return Array.from(server_assets);
}
