import { form, query } from '$app/server';
import * as v from 'valibot';

export const get_keys = query(async () => ['a', 'b']);

export const save = form(
	v.object({
		name: v.optional(v.pipe(v.string(), v.maxLength(11))),
		late: v.optional(v.string()),
		news: v.optional(v.boolean(), false),
		tags: v.optional(v.array(v.string()), []),
		size: v.optional(v.string()),
		kind: v.optional(v.string()),
		volume: v.optional(v.number()),
		count: v.optional(v.number()),
		plan: v.optional(v.string())
	}),
	() => {}
);

export const rename = form(v.object({ title: v.optional(v.string()) }), () => {});

export const draft = form(
	v.object({ title: v.optional(v.string()), content: v.optional(v.string()) }),
	() => {}
);
