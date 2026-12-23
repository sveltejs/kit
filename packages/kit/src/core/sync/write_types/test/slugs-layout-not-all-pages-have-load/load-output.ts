import type { LayoutLoad } from './.svelte-kit/types/$types';

// @ts-expect-error `nested/[slug]` has no `load` that could return the title
export const required: LayoutLoad = () => {};
