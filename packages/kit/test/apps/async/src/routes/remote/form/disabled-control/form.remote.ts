import { form } from '$app/server';
import * as v from 'valibot';

export const save = form(
	v.object({
		note: v.optional(v.string())
	}),
	() => 'submitted'
);
