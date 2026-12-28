import { read } from '$app/server';
import file from './server-only.txt?no-inline';

export const load = async () => ({ text: await read(file).text() });
