import { form, query } from '$app/server';

const names = new Map();

export const get_name = query('unchecked', (id) => names.get(id) ?? 'Old name');

export const touch = form(() => ({ touched: true }));

export const rename = form('unchecked', (data) => {
	names.set(data.id, 'New name');
	return { renamed: true };
});
