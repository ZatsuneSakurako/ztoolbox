import type {baseExtensionToNative, baseNativeToExtension} from "./native/client.js";
import {IUserscriptJson} from "./bo/userscript.js";

/** Requests the extension sends to the host. Each one is answered exactly once. */
export interface ExtensionToNative extends baseExtensionToNative {
	ping: {
		payload: {};
		reply: { pong: true };
	}
	echo: {
		payload: { text: string };
		reply: { text: string };
	};
	sleep: {
		payload: { delay: number };
		reply: { elapsed: number };
	}
	getSettings: {
		payload: { ids?: string[] };
		reply: { data: Record<string, string|number|boolean|null> } | { error: string }
	}
	deleteSettings: {
		payload: { ids: string[] },
		reply: { ids: string[] } | { error: string }
	}
	setSettings: {
		payload: Record<string, string|number|boolean|null>;
		reply: { error: string|false }
	}
	getUserscripts: {
		payload: {},
		reply: { error: string } | { userscripts: IUserscriptJson[], ignoredFiles: string[] }
	}
}

/** Notifications the host pushes to the extension. Fire and forget. */
export interface NativeToExtension extends baseNativeToExtension {
	'host.ready': { payload: { pid: number; startedAt: string; detectedBrowser: { browserName: string | null, browserType: "chrome" | "firefox" | 'ladybird' | null } } };
	'host.disconnect': { payload: {} };
	'host.log': { payload: { level: 'info' | 'warn' | 'error'; message: string } };
	'vault.changed': { payload: { itemCount: number } };
}
