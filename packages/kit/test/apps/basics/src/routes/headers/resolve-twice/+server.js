let count = 0;

/** @type {import('./$types').RequestHandler} */
export function GET({ setHeaders }) {
	setHeaders({ [`x-count-${++count}`]: 'true' });
	return new Response('ok');
}
