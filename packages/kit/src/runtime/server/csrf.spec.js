import { assert, test, describe } from 'vitest';
import { get_self_origin, is_csrf_forbidden, is_remote_forbidden } from './csrf.js';

describe('get_self_origin', () => {
	test('falls back to the request URL origin when paths.origin is unset', () => {
		// The default (`paths.origin: undefined`, meaning "auto") derives the self-origin from
		// `request.url`, preserving the historical CSRF behaviour.
		assert.equal(get_self_origin(undefined, 'http://localhost:4173'), 'http://localhost:4173');
	});

	test('uses the configured paths.origin when set, even if it differs from the request URL origin', () => {
		// This is the case preview deployments and apps behind reverse proxies need: the
		// request URL origin is unknown or differs from the canonical deployment origin,
		// so `paths.origin` is trusted instead.
		assert.equal(
			get_self_origin('http://configured-origin.test', 'http://localhost:4173'),
			'http://configured-origin.test'
		);
	});

	test('uses the configured paths.origin even when the request URL origin is empty', () => {
		assert.equal(get_self_origin('https://my-site.com', ''), 'https://my-site.com');
	});

	test('falls back to the request URL origin when paths.origin is unset and the URL origin is empty', () => {
		assert.equal(get_self_origin(undefined, ''), '');
	});
});

describe('is_csrf_forbidden', () => {
	/** @param {RequestInit & { method?: string; headers?: Record<string, string> }} init */
	const form_post = (init = {}) =>
		new Request('http://self.test/csrf', {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			...init
		});

	test('forbids a form submission whose origin differs from the self-origin', () => {
		assert.equal(
			is_csrf_forbidden({
				request: form_post({
					headers: {
						'content-type': 'application/x-www-form-urlencoded',
						origin: 'http://other.test'
					}
				}),
				request_origin: 'http://other.test',
				self_origin: 'http://self.test',
				trusted_origins: []
			}),
			true
		);
	});

	test('forbids a form submission whose origin matches the request URL origin but not paths.origin', () => {
		// Mirrors the bug fixed by `paths.origin`: when `self_origin` is the configured
		// `paths.origin` rather than the request URL origin, a request whose `origin`
		// header matches the request URL origin (but not `paths.origin`) must be blocked.
		assert.equal(
			is_csrf_forbidden({
				request: form_post({
					headers: {
						'content-type': 'application/x-www-form-urlencoded',
						origin: 'http://localhost:4173'
					}
				}),
				request_origin: 'http://localhost:4173',
				self_origin: 'http://configured-origin.test',
				trusted_origins: []
			}),
			true
		);
	});

	test('allows a form submission whose origin matches the self-origin', () => {
		assert.equal(
			is_csrf_forbidden({
				request: form_post({
					headers: {
						'content-type': 'application/x-www-form-urlencoded',
						origin: 'http://configured-origin.test'
					}
				}),
				request_origin: 'http://configured-origin.test',
				self_origin: 'http://configured-origin.test',
				trusted_origins: []
			}),
			false
		);
	});

	test('allows a foreign origin listed in trusted_origins', () => {
		assert.equal(
			is_csrf_forbidden({
				request: form_post({
					headers: {
						'content-type': 'application/x-www-form-urlencoded',
						origin: 'https://trusted.example.com'
					}
				}),
				request_origin: 'https://trusted.example.com',
				self_origin: 'http://self.test',
				trusted_origins: ['https://trusted.example.com']
			}),
			false
		);
	});

	test('forbids a request with no origin header', () => {
		assert.equal(
			is_csrf_forbidden({
				request: form_post(),
				request_origin: null,
				self_origin: 'http://self.test',
				trusted_origins: []
			}),
			true
		);
	});

	test('forbids a request with no content-type header', () => {
		assert.equal(
			is_csrf_forbidden({
				request: form_post({
					headers: {
						origin: 'https://malicious.test'
					}
				}),
				request_origin: 'https://malicious.test',
				self_origin: 'http://self.test',
				trusted_origins: []
			}),
			true
		);
	});

	test('allows GET requests regardless of origin', () => {
		assert.equal(
			is_csrf_forbidden({
				request: new Request('http://self.test/csrf', {
					method: 'GET',
					headers: { origin: 'https://malicious.test' }
				}),
				request_origin: 'https://malicious.test',
				self_origin: 'http://self.test',
				trusted_origins: []
			}),
			false
		);
	});

	test('allows non-form content types regardless of origin', () => {
		assert.equal(
			is_csrf_forbidden({
				request: new Request('http://self.test/csrf', {
					method: 'POST',
					headers: { 'content-type': 'application/json', origin: 'https://malicious.test' }
				}),
				request_origin: 'https://malicious.test',
				self_origin: 'http://self.test',
				trusted_origins: []
			}),
			false
		);
	});

	test.each(['text/ping', 'Text/Ping', 'text/ping; charset=utf-8'])(
		'forbids browser-generated content type %s with a foreign origin',
		(content_type) => {
			assert.equal(
				is_csrf_forbidden({
					request: new Request('http://self.test/csrf', {
						method: 'POST',
						headers: { 'content-type': content_type, origin: 'https://malicious.test' }
					}),
					request_origin: 'https://malicious.test',
					self_origin: 'http://self.test',
					trusted_origins: []
				}),
				true
			);
		}
	);

	test.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
		'forbids %s with a foreign origin and form content type',
		(method) => {
			assert.equal(
				is_csrf_forbidden({
					request: new Request('http://self.test/csrf', {
						method,
						headers: { 'content-type': 'multipart/form-data', origin: 'https://malicious.test' }
					}),
					request_origin: 'https://malicious.test',
					self_origin: 'http://self.test',
					trusted_origins: []
				}),
				true
			);
		}
	);

	test.each(['HEAD', 'OPTIONS'])(
		'allows %s even with a foreign origin and form content type',
		(method) => {
			assert.equal(
				is_csrf_forbidden({
					request: new Request('http://self.test/csrf', {
						method,
						headers: {
							'content-type': 'application/x-www-form-urlencoded',
							origin: 'https://malicious.test'
						}
					}),
					request_origin: 'https://malicious.test',
					self_origin: 'http://self.test',
					trusted_origins: []
				}),
				false
			);
		}
	);
});

describe('is_remote_forbidden', () => {
	/** @param {RequestInit & { method?: string; headers?: Record<string, string> }} init */
	const remote_call = (init = {}) =>
		new Request('http://self.test/_app/remote/foo/bar', {
			method: 'POST',
			// remote functions accept JSON, not form content — the content-type must not
			// influence the decision (unlike form CSRF)
			headers: { 'content-type': 'application/json' },
			...init
		});

	test('forbids a non-GET remote call whose origin differs from the self-origin', () => {
		assert.equal(
			is_remote_forbidden({
				request: remote_call({
					headers: { 'content-type': 'application/json', origin: 'https://malicious.test' }
				}),
				request_origin: 'https://malicious.test',
				self_origin: 'http://self.test'
			}),
			true
		);
	});

	test('forbids a remote call whose origin matches the request URL origin but not paths.origin', () => {
		// The `paths.origin` override applies identically to remote functions: a request
		// whose `origin` header matches the request URL origin (but not the configured
		// `paths.origin`) must be blocked.
		assert.equal(
			is_remote_forbidden({
				request: remote_call({
					headers: { 'content-type': 'application/json', origin: 'http://localhost:4173' }
				}),
				request_origin: 'http://localhost:4173',
				self_origin: 'http://configured-origin.test'
			}),
			true
		);
	});

	test('allows a non-GET remote call whose origin matches the self-origin', () => {
		assert.equal(
			is_remote_forbidden({
				request: remote_call({
					headers: { 'content-type': 'application/json', origin: 'http://self.test' }
				}),
				request_origin: 'http://self.test',
				self_origin: 'http://self.test'
			}),
			false
		);
	});

	test('forbids a non-GET remote call from an external origin, regardless of trusted_origins', () => {
		// Unlike form submissions, remote function endpoints are an implementation
		// detail, not a public API — `csrf.trustedOrigins` is not honoured, so even
		// an origin that would be trusted for form CSRF is forbidden here.
		assert.equal(
			is_remote_forbidden({
				request: remote_call({
					headers: { 'content-type': 'application/json', origin: 'https://checkout.stripe.com' }
				}),
				request_origin: 'https://checkout.stripe.com',
				self_origin: 'http://self.test'
			}),
			true
		);
	});

	test('forbids a remote call with no origin header', () => {
		assert.equal(
			is_remote_forbidden({
				request: remote_call(),
				request_origin: null,
				self_origin: 'http://self.test'
			}),
			true
		);
	});

	test('allows GET remote calls regardless of origin', () => {
		assert.equal(
			is_remote_forbidden({
				request: new Request('http://self.test/_app/remote/foo/bar', {
					method: 'GET',
					headers: { origin: 'https://malicious.test' }
				}),
				request_origin: 'https://malicious.test',
				self_origin: 'http://self.test'
			}),
			false
		);
	});

	test('does not gate on form content type — forbids a JSON remote call with a foreign origin', () => {
		// Unlike `is_csrf_forbidden`, remote-function protection applies regardless of
		// content type, since remote functions accept `application/json` (and others).
		assert.equal(
			is_remote_forbidden({
				request: remote_call({
					headers: { 'content-type': 'application/json', origin: 'https://malicious.test' }
				}),
				request_origin: 'https://malicious.test',
				self_origin: 'http://self.test'
			}),
			true
		);
	});

	test.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
		'forbids %s remote calls with a foreign origin',
		(method) => {
			assert.equal(
				is_remote_forbidden({
					request: remote_call({
						method,
						headers: { 'content-type': 'application/json', origin: 'https://malicious.test' }
					}),
					request_origin: 'https://malicious.test',
					self_origin: 'http://self.test'
				}),
				true
			);
		}
	);
});

describe('is_csrf_forbidden (Fetch Metadata)', () => {
	test('forbids a cross-site no-cors request with a non-form content type', () => {
		assert.equal(
			is_csrf_forbidden({
				request: new Request('http://self.test/csp-report', {
					method: 'POST',
					headers: {
						'content-type': 'application/reports+json',
						origin: 'https://malicious.test',
						'sec-fetch-site': 'cross-site',
						'sec-fetch-mode': 'no-cors'
					}
				}),
				request_origin: 'https://malicious.test',
				self_origin: 'http://self.test',
				trusted_origins: []
			}),
			true
		);
	});

	test('forbids a same-site no-cors request with a non-form content type', () => {
		assert.equal(
			is_csrf_forbidden({
				request: new Request('https://self.test/csp-report', {
					method: 'POST',
					headers: {
						'content-type': 'application/csp-report',
						origin: 'https://sub.self.test',
						'sec-fetch-site': 'same-site',
						'sec-fetch-mode': 'no-cors'
					}
				}),
				request_origin: 'https://sub.self.test',
				self_origin: 'https://self.test',
				trusted_origins: []
			}),
			true
		);
	});

	test('forbids a cross-site navigate request with a non-form content type', () => {
		assert.equal(
			is_csrf_forbidden({
				request: new Request('http://self.test/submit', {
					method: 'POST',
					headers: {
						'content-type': 'application/octet-stream',
						origin: 'https://malicious.test',
						'sec-fetch-site': 'cross-site',
						'sec-fetch-mode': 'navigate'
					}
				}),
				request_origin: 'https://malicious.test',
				self_origin: 'http://self.test',
				trusted_origins: []
			}),
			true
		);
	});

	test('forbids a cross-site no-cors request with no origin header', () => {
		assert.equal(
			is_csrf_forbidden({
				request: new Request('http://self.test/csp-report', {
					method: 'POST',
					headers: {
						'content-type': 'application/reports+json',
						'sec-fetch-site': 'cross-site',
						'sec-fetch-mode': 'no-cors'
					}
				}),
				request_origin: null,
				self_origin: 'http://self.test',
				trusted_origins: []
			}),
			true
		);
	});

	test('forbids a sec-fetch-site none navigate request with an untrusted origin', () => {
		assert.equal(
			is_csrf_forbidden({
				request: new Request('http://self.test/submit', {
					method: 'POST',
					headers: {
						'content-type': 'application/json',
						origin: 'https://malicious.test',
						'sec-fetch-site': 'none',
						'sec-fetch-mode': 'navigate'
					}
				}),
				request_origin: 'https://malicious.test',
				self_origin: 'http://self.test',
				trusted_origins: []
			}),
			true
		);
	});

	test.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
		'forbids %s cross-site no-cors requests with non-form content type',
		(method) => {
			assert.equal(
				is_csrf_forbidden({
					request: new Request('http://self.test/endpoint', {
						method,
						headers: {
							'content-type': 'application/json',
							origin: 'https://malicious.test',
							'sec-fetch-site': 'cross-site',
							'sec-fetch-mode': 'no-cors'
						}
					}),
					request_origin: 'https://malicious.test',
					self_origin: 'http://self.test',
					trusted_origins: []
				}),
				true
			);
		}
	);

	test('handles whitespace and uppercase Fetch Metadata header values', () => {
		assert.equal(
			is_csrf_forbidden({
				request: new Request('http://self.test/endpoint', {
					method: 'POST',
					headers: {
						'content-type': 'application/json',
						origin: 'https://malicious.test',
						'sec-fetch-site': ' Cross-Site ',
						'sec-fetch-mode': ' NO-CORS '
					}
				}),
				request_origin: 'https://malicious.test',
				self_origin: 'http://self.test',
				trusted_origins: []
			}),
			true
		);
	});

	test('allows a cross-site no-cors request when Origin is listed in trusted_origins', () => {
		assert.equal(
			is_csrf_forbidden({
				request: new Request('http://self.test/csp-report', {
					method: 'POST',
					headers: {
						'content-type': 'application/reports+json',
						origin: 'https://trusted.example.com',
						'sec-fetch-site': 'cross-site',
						'sec-fetch-mode': 'no-cors'
					}
				}),
				request_origin: 'https://trusted.example.com',
				self_origin: 'http://self.test',
				trusted_origins: ['https://trusted.example.com']
			}),
			false
		);
	});

	test('allows a same-origin no-cors request with a non-form content type even without Origin', () => {
		assert.equal(
			is_csrf_forbidden({
				request: new Request('http://self.test/csp-report', {
					method: 'POST',
					headers: {
						'content-type': 'application/reports+json',
						'sec-fetch-site': 'same-origin',
						'sec-fetch-mode': 'no-cors'
					}
				}),
				request_origin: null,
				self_origin: 'http://self.test',
				trusted_origins: []
			}),
			false
		);
	});

	test('allows a cross-site cors request with a non-form content type', () => {
		assert.equal(
			is_csrf_forbidden({
				request: new Request('http://self.test/api/data', {
					method: 'POST',
					headers: {
						'content-type': 'application/json',
						origin: 'https://api-consumer.example',
						'sec-fetch-site': 'cross-site',
						'sec-fetch-mode': 'cors'
					}
				}),
				request_origin: 'https://api-consumer.example',
				self_origin: 'http://self.test',
				trusted_origins: []
			}),
			false
		);
	});

	test('still forbids a cross-site cors request with a form content type (text/plain)', () => {
		assert.equal(
			is_csrf_forbidden({
				request: new Request('http://self.test/form', {
					method: 'POST',
					headers: {
						'content-type': 'text/plain',
						origin: 'https://malicious.test',
						'sec-fetch-site': 'cross-site',
						'sec-fetch-mode': 'cors'
					}
				}),
				request_origin: 'https://malicious.test',
				self_origin: 'http://self.test',
				trusted_origins: []
			}),
			true
		);
	});

	test('allows a non-browser request with a non-form content type when Fetch Metadata headers are absent', () => {
		assert.equal(
			is_csrf_forbidden({
				request: new Request('http://self.test/api/webhook', {
					method: 'POST',
					headers: {
						'content-type': 'application/json'
					}
				}),
				request_origin: null,
				self_origin: 'http://self.test',
				trusted_origins: []
			}),
			false
		);
	});

	test.each(['GET', 'HEAD', 'OPTIONS'])(
		'allows %s requests regardless of Fetch Metadata headers',
		(method) => {
			assert.equal(
				is_csrf_forbidden({
					request: new Request('http://self.test/page', {
						method,
						headers: {
							origin: 'https://malicious.test',
							'sec-fetch-site': 'cross-site',
							'sec-fetch-mode': 'navigate'
						}
					}),
					request_origin: 'https://malicious.test',
					self_origin: 'http://self.test',
					trusted_origins: []
				}),
				false
			);
		}
	);
});
