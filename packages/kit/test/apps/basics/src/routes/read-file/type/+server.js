import { read } from '$app/server';
import csv from './table.csv?url&no-inline';
import unknown from './data.unknownext?url&no-inline';

/** @type {Record<string, string>} */
const assets = { csv, unknown };

/** @type {import('./$types').RequestHandler} */
export function GET({ url, fetch }) {
	const asset = assets[url.searchParams.get('file') ?? ''];
	return url.searchParams.has('fetch') ? fetch(asset) : read(asset);
}
