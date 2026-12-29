import type {baseExtensionToNative, baseNativeToExtension} from "./native/client.js";

/** Requests the extension sends to the host. Each one is answered exactly once. */
export interface ExtensionToNative extends baseExtensionToNative {
	echo: {
		payload: { text: string };
		reply: { text: string };
	};
	sleep: {
		payload: { delay: number };
		reply: { elapsed: number };
	}
}

/** Notifications the host pushes to the extension. Fire and forget. */
export interface NativeToExtension extends baseNativeToExtension {
	'host.ready': { payload: { pid: number; startedAt: string } };
	'host.log': { payload: { level: 'info' | 'warn' | 'error'; message: string } };
	'vault.changed': { payload: { itemCount: number } };
}
