import { BROWSER } from 'esm-env';

export const text_encoder = new TextEncoder();

/**
 * `ReadableStream.from`, for runtimes that don't support it (as of writing, every Bun release)
 * @template T
 * @param {AsyncIterable<T>} iterable
 * @returns {ReadableStream<T>}
 */
export function stream_from_iterable(iterable) {
	// TODO remove the casts once TypeScript's lib includes `ReadableStream.from`
	if (/** @type {any} */ (ReadableStream).from) {
		return /** @type {any} */ (ReadableStream).from(iterable);
	}

	const iterator = iterable[Symbol.asyncIterator]();
	return new ReadableStream({
		async pull(controller) {
			const { value, done } = await iterator.next();
			if (done) controller.close();
			else controller.enqueue(value);
		},
		async cancel(reason) {
			await iterator.return?.(reason);
		}
	});
}

/**
 * @param {string} head
 * @param {AsyncIterable<string>} chunks
 * @returns {ReadableStream<Uint8Array>} `head` followed by each non-empty chunk, encoded
 */
export function stream_text(head, chunks) {
	return stream_from_iterable(
		(async function* () {
			yield text_encoder.encode(head);
			for await (const chunk of chunks) {
				if (chunk) yield text_encoder.encode(chunk);
			}
		})()
	);
}
export const text_decoder = new TextDecoder();

/**
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function base64_encode(bytes) {
	// TODO replace with `bytes.toBase64()` when we require Node >= 25
	// Using `Buffer` is faster than iterating
	if (!BROWSER && globalThis.Buffer) {
		return globalThis.Buffer.from(bytes).toString('base64');
	}

	let binary = '';

	// one string per 0x8000 bytes instead of one per byte. that many arguments
	// per call is within every engine's limit (devalue uses the same chunk size)
	for (let i = 0; i < bytes.length; i += 0x8000) {
		binary += String.fromCharCode.apply(null, /** @type {any} */ (bytes.subarray(i, i + 0x8000)));
	}

	return btoa(binary);
}

/**
 * @param {string} encoded
 * @returns {Uint8Array}
 */
export function base64_decode(encoded) {
	// TODO replace with `Uint8Array.fromBase64(encoded)` when we require Node >= 25
	// Using `Buffer` is faster than iterating
	if (!BROWSER && globalThis.Buffer) {
		const buffer = globalThis.Buffer.from(encoded, 'base64');
		return new Uint8Array(buffer);
	}

	const binary = atob(encoded);
	const bytes = new Uint8Array(binary.length);

	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}

	return bytes;
}
