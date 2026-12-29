import * as env from '$app/env/private';
import { name } from './service-worker.js';

export const log = () => console.log('Logging private env', name, env);
