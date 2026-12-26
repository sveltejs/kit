import { command } from '$app/server';

export const upload = command('unchecked', async ({ nested: [{ file }], again }) => {
	// forwarding the file only works if it's a genuine `File`
	const body = new FormData();
	body.append('file', file, 'renamed.txt');
	const forwarded = /** @type {File} */ (body.get('file'));

	return {
		name: file.name,
		type: file.type,
		last_modified: file.lastModified,
		text: await file.text(),
		forwarded: await forwarded.text(),
		same: file === again
	};
});

export const echo = command('unchecked', (value) => value);
