import { expect, test } from 'vitest';
import { build, timeout } from './utils.js';

// ordinarily server-only modules are allowed during testing, since Vitest can't differentiate
const env = { TEST: 'false' };

test('#lib/*.server.* is not statically importable from the client', { timeout }, () => {
	expect(build('server-only-module', env)).toContainKitDiagnostic('server_only_import', {
		contains: ['#lib/test.server.js', ' src/routes/+page.svelte imports\n  #lib/test.server.js']
	});
});

test('#lib/*.server.* is not dynamically importable from the client', { timeout }, () => {
	expect(build('server-only-module-dynamic-import', env)).toContainKitDiagnostic('server_only_import', {
		contains: ['#lib/test.server.js']
	});
});

test('#lib/**/server/* is not statically importable from the client', { timeout }, () => {
	expect(build('server-only-folder', env)).toContainKitDiagnostic('server_only_import', {
		contains: ['#lib/blah/server/something/private.js']
	});
});

test('#lib/**/server/* is not dynamically importable from the client', { timeout }, () => {
	expect(build('server-only-folder-dynamic-import', env)).toContainKitDiagnostic('server_only_import', {
		contains: ['#lib/blah/server/something/private.js']
	});
});

test(
	'a server-only module imported by both server and client code reports the browser import',
	{ timeout },
	() => {
		// Regression test for https://github.com/sveltejs/kit/issues/16232 —
		// the guard must search all importers, not just the first, otherwise it
		// could follow a server-only branch and throw "An impossible situation occurred"
		// instead of reporting the real client-side import.
		expect(build('server-only-shared', env)).toContainKitDiagnostic('server_only_import', {
			contains: ['#lib/secret.server.js']
		});
	}
);

test('#lib/**/server/* is not importable from param matchers', { timeout }, () => {
	expect(build('server-only-params', env)).toContainKitDiagnostic('server_only_import', {
		contains: ['#lib/server/secret.js', ' src/params.js imports\n  #lib/server/secret.js']
	});
});

test('#lib/*.server.* is not importable from the client with a query containing a slash', { timeout }, () => {
	expect(build('server-only-module-query', env)).toContainKitDiagnostic('server_only_import', {
		contains: ['#lib/test.server.js']
	});
});

test('#lib/**/server/* is not importable from a web worker', { timeout }, () => {
	const output = build('server-only-worker', env);
	expect(output.match(/resolving secret/g)).toHaveLength(1);
	expect(output).toContainKitDiagnostic('server_only_import', {
		contains: ['#lib/server/secret.js', ' #lib/worker.js imports\n  #lib/server/secret.js']
	});
});

test('the entry of a service worker is reported even if another module imports it', { timeout }, () => {
	expect(build('server-only-service-worker', env)).toContainKitDiagnostic('server_only_import', {
		contains: [' src/service-worker/index.js imports\n  src/service-worker/helper.js imports\n   #lib/test.server.js']
	});
});
