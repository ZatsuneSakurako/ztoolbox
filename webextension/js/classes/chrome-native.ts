import {getCurrentTab} from "../utils/getCurrentTab.js";
import {io, type Socket} from "../../lib/socket.io.esm.min.js";
import {isServiceWorker} from "../utils/browserDetect.js";
import {updateStyles} from "../variousFeatures/contentStyles.js";
import {getPanelPorts} from "../panelPort.js";
import type {ClientToServerEvents, IChromeExtensionData, ServerToClientEvents} from "./bo/chromeNative.js";
import {IUserscriptJson} from "./bo/userscript.js";
import {NativeMessagingClient} from "./native/client.js";
import type {ExtensionToNative, NativeToExtension} from "./chrome-native_protocol.js";



let isConnected = false;
export function isNativeConnected() {
	return isConnected;
}

/**
 * ./scripts/nativeMessaging_install.sh install --name "eu.zatsunesakurako.ztoolbox" --script "webextension/js/classes/chrome-native_host.js" --chrome "<chromeId>" --firefox "<firefoxId>"
 */
const host = new NativeMessagingClient<ExtensionToNative,NativeToExtension>('eu.zatsunesakurako.ztoolbox');
host.on('host.ready', (readyEvent) => {
	console.info('[ChromeNativeMessaging] host.ready :', readyEvent);

	isConnected = true;
	for (let panelPort of getPanelPorts()) {
		panelPort.postMessage({
			id: 'isConnected',
			data: isConnected,
		});
	}

	refreshPreferences()
		.catch(console.error);

	updateStyles()
		.catch(console.error);
});
host.on('host.disconnect', (disconnectEvent) => {
	console.info('[ChromeNativeMessaging] host.disconnect :', disconnectEvent);

	isConnected = false;
	for (let panelPort of getPanelPorts()) {
		panelPort.postMessage({
			id: 'isConnected',
			data: isConnected,
		});
	}
});
host.on('host.log', (payload) => {
	console[payload.level]('[ChromeNativeMessaging] host.log : ', payload.message);
});

const preferences = new Map<string, any | undefined>();
async function refreshPreferences(ids?:string[]): Promise<void> {
	const result = await host.request('getSettings', (ids && ids.length > 0) ? { ids } : {});
	if ('error' in result) {
		throw new Error(result.error);
	}

	preferences.clear();
	for (let [id, value] of Object.entries(result.data)) {
		preferences.set(id, value);
	}

	for (let panelPort of getPanelPorts()) {
		panelPort.postMessage({
			id: 'preference_update',
			changes: result.data,
		});
	}
}

export async function getUserscripts(): Promise<IUserscriptJson[] | void> {
	const result = await host.request('getUserscripts', {});
	if ('error' in result) throw result.error;
	return result.userscripts;
}





let chrome_native_token: string|null = null;
// noinspection JSUnusedGlobalSymbols
const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io('ws://localhost:42080', {
	reconnectionDelay: 2000,
	reconnectionDelayMax: 10000,
	randomizationFactor: 1, // Not needed, only local server
	query: {
		get token() {
			return chrome_native_token ?? undefined
		}
	},
	transports: ['websocket'],
	autoConnect: false
});

let initLaunched = false;
async function init() {
	if (initLaunched) return;
	initLaunched = true;

	let haveBackgroundPage = false;
	if (typeof chrome.runtime.getBackgroundPage === 'function') {
		try {
			await chrome.runtime.getBackgroundPage();
			haveBackgroundPage = true;
		} catch (e) {
			console.debug(e)
		}
	}
	if (haveBackgroundPage) {
		/*
		 * TODO clean when Firefox support real manifest v3
		 * If background page present, then running in Firefox without full manifest v3 support
		 */
		if (location.pathname.endsWith('panel.html')) {
			console.debug('Ignoring "chromeNative" websocket');
			return;
		}
	}


	chrome_native_token = (await chrome.storage.local.get([
		'chrome_native_token',
	]))?.chrome_native_token ?? null;
	if (chrome_native_token) {
		socket.connect();
	} else {
		console.error('[chrome-native]', 'Missing token !');
	}
	setInterval(() => {
		socket.emit('ping', function (reply) {
			if (reply.error || ('result' in reply && reply.result !== 'pong')) {
				console.error('[ping]', reply)
			}
		});
	}, 10000);
}

chrome.runtime.onStartup.addListener(() => {
	init()
		.catch(console.error)
	;
});
chrome.runtime.onInstalled.addListener(() => {
	init()
		.catch(console.error)
	;
});
if (!isServiceWorker) {
	init()
		.catch(console.error)
	;
}



socket.on('connect', function () {
	console.info('[ws open]', 'WEBSOCKET_OPENED: client connected to server');
});

socket.on('connect_error', function (err) {
	console.error('[ws error]', 'Socket encountered error: ' + err.message);
});

socket.on('ws open', function (err) {
	console.log('[NativeMessaging]', 'ws open', err);

	sendSocketData()
		.catch(console.error);
});

socket.on('disconnect', function (reason, description) {
	console.log('[NativeMessaging]', 'ws close', reason, description);
});

socket.on('log', function (...args:any[]) {
	console.log('[NativeMessaging] log', ...args);
});



socket.on('ping', function (cb) {
	cb({
		error: false,
		result: 'pong'
	});
});


socket.on('openUrl', (url:string, cb) => {
	if (!url) {
		return;
	}

	(async () => {
		const tab = await chrome.tabs.create({
			url: url,
			active: true
		})
			.catch(console.error)
		;
		cb({
			error: false,
			result: !tab,
		});
	})();
});

export function openUrlNative(socketId:string, tabId:number, url:string) {
	return socket.emit('openUrl', socketId, url, function (reply) {
		if ('error' in reply && reply.error === false) {
			console.log('[openUrlNative]', reply);
			chrome.tabs.remove(tabId)
				.catch(console.error);
		} else {
			console.error('[openUrlNative]', reply);
		}
	});
}

socket.on('closeActiveUrl', async (url) => {
	const activeTab = await getCurrentTab()
		.catch(console.error)
	;
	console.log('[NativeMessaging]', 'closeActiveUrl type', activeTab?.url);
	if (url && activeTab?.url === url && activeTab.id !== undefined) {
		await chrome.tabs.remove(activeTab.id)
			.catch(console.error)
		;
	}
});





async function getBrowserName() {
	if (!!navigator?.userAgentData) {
		const searchedBrands = new Set(['vivaldi', 'firefox', 'opera', 'brave'])
		const browserBrand = navigator.userAgentData.brands
			.find(uaBrandData => searchedBrands.has(uaBrandData.brand.toLowerCase()))
		;
		if (browserBrand) {
			return `${browserBrand.brand} ${browserBrand.version ?? ''}`;
		}
	}

	const firstBookmark: (chrome.bookmarks.BookmarkTreeNode & {
		speeddial?: any
		bookmarkbar?: any
	}) | undefined = (await chrome.bookmarks.getTree()).at(0);
	let browserName:string | undefined = undefined;
	/**
	 * Properties "speeddial" and "bookmarkbar" should only exist in Vivaldi
	 */
	// noinspection JSUnresolvedReference no types, vivaldi only
	if (firstBookmark?.speeddial !== undefined && firstBookmark?.bookmarkbar !== undefined) {
		browserName = 'Vivaldi';
	} else {
		const firefox = navigator.userAgent.split(' ')
			.find(str => str.toLowerCase().startsWith('firefox'))
		;
		if (firefox) {
			browserName = firefox.replace('/', ' ')
		} else if (navigator.userAgentData) {
			const chrome = navigator.userAgentData.brands
				.find(data => data.brand.toLowerCase() === 'chromium')
			;
			const edge = navigator.userAgentData.brands
				.find(data => data.brand.toLowerCase() === 'microsoft edge')
			;
			if (edge) {
				browserName = `MS Edge ${edge?.version ?? ''}`.trim();
			} else {
				browserName = `Chrome ${chrome?.version ?? ''}`.trim();
			}
		}
	}
	return browserName;
}

async function sendSocketData() {
	socket.emit('updateSocketData', {
		userAgent: navigator.userAgent,
		browserName: await getBrowserName(),
		extensionId: chrome.runtime.id,
	});
}

let socketsData: Record<string, IChromeExtensionData> | null = null;
socket.on('onUpdateSocketsData', function (_socketsData) {
	console.info('[NativeMessaging] onUpdateSocketsData', _socketsData);
	if (socket.id !== undefined) delete _socketsData[socket.id];
	socketsData = _socketsData;
});

export function getSocketsData() {
	return socketsData;
}





const timeout = 5000;

export async function ping() {
	try {
		const {result} = await socket.timeout(timeout).emitWithAck('ping');
		console.info('[NativeMessaging] ping :', result);
	} catch (e) {
		console.error(e);
	}
}

export function getPreference(id:string): any {
	return preferences.get(id);
}
