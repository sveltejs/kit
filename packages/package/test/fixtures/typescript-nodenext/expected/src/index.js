import './runes.svelte.js';
import.meta.glob('./helper*.js');
const load = (lang) => import(`./locales/${lang}.js`);
export { default as Test } from './Test.svelte';
