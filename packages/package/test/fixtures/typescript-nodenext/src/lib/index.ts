import './runes.svelte.ts';
import.meta.glob('./helper*.ts');
const load = (lang: string) => import(`./locales/${lang}.ts`);
export { default as Test } from './Test.svelte';
