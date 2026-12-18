/** @import { Message } from '@sveltejs/message-box' */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generate, read_messages } from '../../../kit-messages/scripts/generate.js';

const kit_dir = fileURLToPath(new URL('../../', import.meta.url));
const assets_dir = new URL('../../../../documentation/docs/+assets/', import.meta.url);

generate(kit_dir, {
	templates: fileURLToPath(new URL('./templates/', import.meta.url)),
	script: 'scripts/process-messages/index.js'
});

/** @type {Record<string, Omit<Message, 'code'> & { code: undefined }>} */
const all = {};

for (const [category, messages] of read_messages(kit_dir)) {
	for (const message of messages) {
		if (message.code in all) {
			throw new Error(`Duplicate message code ${category}/${message.code}`);
		}

		all[message.code] = { ...message, code: undefined };
	}
}

fs.mkdirSync(assets_dir, { recursive: true });
fs.writeFileSync(new URL('messages.json', assets_dir), JSON.stringify(all, null, '\t'));
