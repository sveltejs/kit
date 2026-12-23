// Makes `sync` use TypeScript 6 in tests, which don't load it themselves
import { load_typescript, set_typescript } from '../src/core/sync/typescript/index.js';

set_typescript(await load_typescript('typescript'));
