import {updateStyles} from "../variousFeatures/contentStyles.js";
import {getPanelPorts} from "../panelPort.js";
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
let lastHostReady:NativeToExtension['host.ready']['payload'] | {
	detectedBrowser: NativeToExtension['host.ready']['payload']['detectedBrowser']
} | null = (() => {
	if (!!navigator?.userAgentData) {
		const isLadybird = /Ladybird/i.test(navigator.userAgent);
		if (isLadybird) {
			return {
				detectedBrowser: {
					browserName: "Ladybird",
					browserType: 'ladybird'
				}
			}
		}

		const searchedBrands = new Set(['vivaldi', 'firefox', 'opera', 'brave'])
		const browserBrand = navigator.userAgentData.brands
			.find(uaBrandData => searchedBrands.has(uaBrandData.brand.toLowerCase()))
		;
		if (browserBrand && browserBrand.brand !== null) {
			return {
				detectedBrowser: {
					browserName: browserBrand.brand,
					browserType: (browserBrand.brand === 'firefox' ? 'firefox' : 'chrome'),
				},
			} as const;
		}
	}
	return null;
})();
host.on('host.ready', async (readyEvent) => {
	console.info('[ChromeNativeMessaging] host.ready :', readyEvent);

	isConnected = true;
	lastHostReady = readyEvent;



	/*
	 * TODO clean when Firefox support real manifest v3
	 * If background page present, then running in Firefox without full manifest v3 support
	 */
	let haveBackgroundPage = location.pathname.endsWith('panel.html');
	if (!haveBackgroundPage && typeof chrome.runtime.getBackgroundPage === 'function') {
		try {
			await chrome.runtime.getBackgroundPage();
			haveBackgroundPage = true;
		} catch (e) {
			console.debug(e);
		}
	}
	if (haveBackgroundPage) {
		console.debug('Ignoring "chromeNative" websocket');
		return;
	}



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



export function getPreference(id:string): any {
	return preferences.get(id);
}
