// Makes `sync` use TypeScript 7 (installed as `@typescript/native`) instead of TypeScript 6
import { load_typescript, set_typescript } from '../src/core/sync/typescript/index.js';

const facade = await load_typescript('@typescript/native');
if (!facade) throw new Error('Could not load TypeScript 7 from @typescript/native');

set_typescript(facade);
