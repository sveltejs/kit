import { read } from '$app/server';
import file from './file.txt?url';

export function GET() {
	try {
		return read(file);
	} catch (e) {
		return new Response(/** @type {Error} */ (e).message);
	}
}
