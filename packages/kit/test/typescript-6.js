// Makes `sync` use TypeScript 6 in specs that call it directly, unless the project selected TypeScript 7
import { load_typescript, set_typescript, ts } from '../src/core/sync/typescript/index.js';

if (!ts) set_typescript(await load_typescript('typescript'));
