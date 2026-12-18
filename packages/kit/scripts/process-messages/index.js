/** @import { Message } from '@sveltejs/message-box' */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generate, read_messages } from '../../../kit-messages/scripts/generate.js';

const packages_dir = new URL('../../../', import.meta.url);
const assets_dir = new URL('../../../../documentation/docs/+assets/', import.meta.url);

generate(fileURLToPath(new URL('kit/', packages_dir)), {
	templates: fileURLToPath(new URL('./templates/', import.meta.url)),
	script: 'scripts/process-messages/index.js'
});

/** @type {Record<string, Omit<Message, 'code'> & { code: undefined }>} */
const all = {};

// codes share the `/e/kit/` namespace, so every package's messages are documented together.
// kit goes first to keep its messages at the top of the json file
const packages = fs
	.readdirSync(packages_dir)
	.filter((name) => fs.existsSync(new URL(`${name}/messages/`, packages_dir)))
	.sort((a, b) => (a === 'kit' ? -1 : b === 'kit' ? 1 : a < b ? -1 : 1));

for (const name of packages) {
	const categories = read_messages(fileURLToPath(new URL(`${name}/`, packages_dir)));

	for (const [category, messages] of categories) {
		for (const message of messages) {
			if (message.code in all) {
				throw new Error(`Duplicate message code ${name}/${category}/${message.code}`);
			}

			all[message.code] = { ...message, code: undefined };
		}
	}
}

fs.mkdirSync(assets_dir, { recursive: true });
fs.writeFileSync(new URL('messages.json', assets_dir), JSON.stringify(all, null, '\t'));
