// Makes `sync` use TypeScript 6 for every root
import { load_typescript, set_typescript } from '../src/core/sync/typescript/index.js';

set_typescript(await load_typescript('typescript'));
