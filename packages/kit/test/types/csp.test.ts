import { sveltekit } from '@sveltejs/kit/vite';
import type { Csp } from '../../src/types/private.js';

'*' satisfies Csp.Source;
'*' satisfies Csp.HostSource;
'*' satisfies Csp.FrameSource;

// Wildcard hosts can also be restricted by scheme and port.
'https://*' satisfies Csp.HostSource;
'*:443' satisfies Csp.HostSource;
'https://*:*' satisfies Csp.HostSource;

sveltekit({
	csp: {
		directives: {
			'default-src': ['*'],
			'img-src': ['*', 'data:', 'blob:'],
			'frame-ancestors': ['*'],
			'script-src': ['*', 'self', 'strict-dynamic', 'nonce-test'],
			'connect-src': ['https://*', '*:443', 'wss://*:*']
		},
		reportOnly: {
			'img-src': ['*', 'data:', 'blob:'],
			'frame-ancestors': ['*'],
			'report-uri': ['/csp-report']
		}
	}
});

// @ts-expect-error Arbitrary strings are still not valid sources.
'not-a-source' satisfies Csp.Source;

// @ts-expect-error Script keywords are not valid ancestor sources.
'unsafe-inline' satisfies Csp.FrameSource;

sveltekit({
	csp: {
		directives: {
			// @ts-expect-error Non-source directives do not accept host wildcards.
			sandbox: ['*']
		}
	}
});
