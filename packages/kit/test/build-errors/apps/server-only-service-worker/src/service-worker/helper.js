import { should_explode } from '../lib/test.server.js';
import { name } from './index.js';

export const explode = () => console.log(name, should_explode);
