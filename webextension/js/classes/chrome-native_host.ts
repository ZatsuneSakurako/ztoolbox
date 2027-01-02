#!/usr/bin/env node
import utils from "node:timers/promises";
import {NativeMessagingHost} from "./native/host.js";
import type {ExtensionToNative, NativeToExtension} from "./chrome-native_protocol.js";
import path from "node:path";
import * as fs from "node:fs";
import {errorToString} from "../utils/errorToString.js";
import {IUserscriptJson} from "./bo/userscript.js";
import {Userscript} from "./Userscript.js";

const startedAt = new Date().toISOString(),
	PROJECT_PATH = path.normalize(import.meta.dirname + '/../../../'),
	DATA_PATH = path.normalize(PROJECT_PATH + '/../ztoolbox-data/'),
	SETTINGS_PATH = path.normalize(DATA_PATH + '/settings.json'),
	USERSCRIPTS_PATH = path.normalize(DATA_PATH + '/userscripts/');



function detectBrowser() {
	let browserName:string|null = null,
		browserType:'chrome'|'firefox'|null = null;
	if ('CHROME_WRAPPER' in process.env && process.env.CHROME_WRAPPER) {
		browserType = 'chrome';

		const chromeWrapperBaseName = path.basename(process.env.CHROME_WRAPPER);
		if (chromeWrapperBaseName.includes('brave')) {
			browserName = 'brave';
		} else if (chromeWrapperBaseName.includes('vivaldi')) {
			browserName = 'vivaldi';
		} else if (chromeWrapperBaseName.includes('opera')) {
			browserName = 'opera';
		} else {
			browserName = 'chrome';
		}
	}

	return { browserName, browserType };
}



/**
 * Node must write to stderr only: stdout is the message channel.
 */
function log(level: 'info' | 'warn' | 'error', message: string): void {
	host.emit('host.log', {level, message })
		.catch(e => {
			process.stderr.write(`${errorToString(e)}\n`);
		});
}


const host = new NativeMessagingHost<ExtensionToNative, NativeToExtension>();

host.on('ping', (_) => {
	return { pong: true } as const;
});

host.on('echo', ({ text }) => {
	log('info', text);
	return { text };
});

host.on('sleep', async ({ delay }) => {
	const start = Date.now();
	await utils.scheduler.wait(delay);
	return { elapsed: (Date.now() - start) };
});

host.on('getSettings', (payload) => {
	try {
		const data = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
		if (data && typeof data === 'object') {
			if (Array.isArray(payload.ids)) {
				const output:Record<string, string|number|boolean|null> = {};
				for (let id of payload.ids) {
					output[id] = data[id];
				}
				return { data: output };
			}

			return { data };
		}
	} catch (e) {
		return { error: errorToString(e) };
	}
	return { error: 'UNKNOWN_ERROR' };
});

host.on('deleteSettings', (payload) => {
	try {
		const data = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
		if (data && typeof data === 'object') {
			const deleted:string[] = [];
			for (let id of payload.ids) {
				if (id in data) {
					delete data[id];
					deleted.push(id);
				}
			}
			fs.writeFileSync(SETTINGS_PATH, JSON.stringify(Object.assign(data, payload)), 'utf8');
			return { ids: deleted };
		}
	} catch (e) {
		return { error: errorToString(e) };
	}
	return { error: 'UNKNOWN_ERROR' };
});

host.on('setSettings', (newData) => {
	try {
		const data = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
		if (data && typeof data === 'object') {
			fs.writeFileSync(SETTINGS_PATH, JSON.stringify(Object.assign(data, newData)), 'utf8');
			return { error: false } as const;
		}
	} catch (e) {
		return { error: errorToString(e) };
	}
	return { error: 'UNKNOWN_ERROR' };
});

host.on('getUserscripts', async (_) => {
	if (!fs.existsSync(USERSCRIPTS_PATH)) {
		log("error", `Path not found : ${JSON.stringify(USERSCRIPTS_PATH)}`);
		return { userscripts: [], ignoredFiles: [] };
	}

	try {
		const userscripts = Userscript.search(USERSCRIPTS_PATH),
			result: IUserscriptJson[] = [];

		for (let userscript of userscripts.userscripts) {
			try {
				await userscript.processContent(PROJECT_PATH);
				result.push(userscript.toJSON());
			} catch (e) {
				return { error: `${userscript.filePath}: ${errorToString(e)}` };
			}
		}

		return  {
			userscripts: result,
			ignoredFiles: userscripts.ignoredFiles,
		}
	} catch (e) {
		return { error: errorToString(e) };
	}
});

// Chrome closes the pipe when the extension disconnects; the next write fails
// with EPIPE and that is a clean shutdown, not a crash.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
	if (error.code === 'EPIPE') {
		process.exit(0);
	}
	throw error;
});

await host.emit('host.ready', { pid: process.pid, startedAt, detectedBrowser: detectBrowser(), });
await host.listen();
