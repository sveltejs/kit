import { form } from '$app/server';
import * as v from 'valibot';

export const pick = form(
	v.object({
		ids: v.optional(v.array(v.string()), [])
	}),
	(data) => data.ids
);
