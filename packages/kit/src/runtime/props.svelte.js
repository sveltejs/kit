/** @import { Component } from 'svelte'; */
/** @import { Page } from '$app/state'; */

import { noop } from '../utils/functions.js';

export class Props {
	/** @type {Page} */
	page;

	/**
	 * An array of the `+layout.svelte` and `+page.svelte` component instances
	 * that currently live on the page — used for capturing and restoring snapshots.
	 * It's updated/manipulated through `bind:this` in `Root.svelte`.
	 * @type {Array<Record<string, any>>}
	 * @deprecated only used for `export const snapshot` — TODO 4.0 get rid
	 */
	components = [];

	/** @type {any} */
	form;

	/** @type {App.Error | undefined} */
	error;

	/** @type {RenderNode} */
	tree;

	/** @type {(error: unknown, reset: () => void) => void} */
	onerror;

	/**
	 * @param {{
	 *   page: Page;
	 *   tree: RenderNode;
	 *   form: any;
	 *   error: App.Error | undefined;
	 *   onerror?: (error: unknown, reset: () => void) => void;
	 * }} props
	 */
	constructor({ page, tree, form, error, onerror = noop }) {
		this.page = page;
		this.tree = tree;
		this.onerror = onerror;

		this.form = $state.raw(form);
		this.error = $state.raw(error);
	}
}

export class RenderNode {
	/** @type {Component} */
	component;

	/**
	 * The `+error.svelte` that guards this node. On the client it can arrive after the node renders
	 * @type {Component | undefined}
	 */
	error = $state.raw();

	/**
	 * Whether an error boundary wraps this node. True while `error` is loading, so that an
	 * error thrown in the meantime is caught instead of leaving the page broken
	 * @type {boolean}
	 */
	guarded = $state.raw(false);

	/** @type {Record<string, any>} */
	data = $state.raw({});

	/** @type {RenderNode | undefined} */
	child = $state.raw();

	/**
	 *
	 * @param {Component} component
	 * @param {Component | undefined} error
	 * @param {Promise<Component | undefined>} [pending] resolves to `error` once it has loaded
	 */
	constructor(component, error, pending) {
		this.component = component;
		this.error = error;
		this.guarded = !!error || !!pending;

		void pending?.then((error) => {
			this.error = error;
			this.guarded = !!error;
		});
	}
}
