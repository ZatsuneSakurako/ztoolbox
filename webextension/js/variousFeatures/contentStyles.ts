import {getUserscripts} from "../classes/chrome-native.js";
import {_tabStylesStoreKey, _userStylesStateStoreKey, _userStylesStoreKey, webRequestFilter,} from "../constants.js";
import {contentScripts} from "./contentScripts.js";
import {errorToString} from "../utils/errorToString.js";
import {IUserscriptJson_resolved, UserScript, UserStyle, UserStyleTabData} from "./types.js";
import {IUserscriptJson} from "../classes/bo/userscript.js";

type chromeOnCommittedDetails = Parameters<Parameters<typeof chrome.webNavigation.onCommitted.addListener>[0]>[0];

type StoredRequestDetails = {
	method: string;
	status: number;
	timeStamp: number;
	ip?: string;
	responseHeaders?: { name: string; value?: string }[];
};

const supportedInjectAs = ['user', 'author', 'adoptedCss'];

async function getSessionValue<T>(key: string): Promise<T | undefined> {
	const stored = await chrome.storage.session.get(key)
		.catch(console.error);
	if (!stored || !(key in stored)) return undefined;
	return stored[key] as T | undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

export class ContentStyles {
	#userStyles: UserStyle[] | null = null;
	#userStyleStates: Record<string, boolean> | null = null;
	#tabData: Record<string, UserStyleTabData> | null = null;

	private constructor() {
		chrome.storage.onChanged.addListener((changes, areaName) => {
			this.#onStorageChange(changes, areaName);
		});
	}

	static #instance: ContentStyles;

	static get instance(): ContentStyles {
		return ContentStyles.#instance;
	}

	static async load(): Promise<ContentStyles> {
		const instance = new ContentStyles();
		ContentStyles.#instance = instance;
		await instance.load();
		return instance;
	}

	async load(): Promise<void> {
		if (!this.#userStyles) {
			const stored = await getSessionValue<unknown>(_userStylesStoreKey);
			if (stored === undefined) {
				this.#userStyles = [];
			} else if (!Array.isArray(stored)) {
				throw new Error('userStyles must be an array');
			} else {
				this.#userStyles = stored as UserStyle[];
			}
		}

		if (!this.#userStyleStates) {
			const stored = await getSessionValue<unknown>(_userStylesStateStoreKey);
			if (stored === undefined) {
				this.#userStyleStates = {};
			} else if (!isPlainObject(stored)) {
				throw new Error('userStyleStates must be an object');
			} else {
				this.#userStyleStates = stored as Record<string, boolean>;
			}
		}

		if (!this.#tabData) {
			const stored = await getSessionValue<unknown>(_tabStylesStoreKey);
			if (stored === undefined) {
				this.#tabData = {};
			} else if (!isPlainObject(stored)) {
				throw new Error('tabData must be an object');
			} else {
				this.#tabData = stored as Record<string, UserStyleTabData>;
			}
		}
	}

	#onStorageChange(changes: Record<string, chrome.storage.StorageChange>, areaName: string): void {
		if (areaName !== 'session') return;

		if (_userStylesStoreKey in changes) {
			const oldValue = changes[_userStylesStoreKey].oldValue as UserStyle[] | undefined;
			const newValue = changes[_userStylesStoreKey].newValue as UserStyle[] | undefined;

			(async () => {
				await updateTabStyles(oldValue, true)
					.catch(console.error);
				this.#userStyles = newValue ?? [];
				await updateTabStyles(newValue);
			})()
				.catch(console.error);
		} else if (_userStylesStateStoreKey in changes) {
			this.#userStyleStates = changes[_userStylesStateStoreKey].newValue as Record<string, boolean>;

			updateTabStyles(this.#userStyles)
				.catch(console.error);
		}
	}

	set userStyles(newValue: UserStyle[]) {
		if (!Array.isArray(newValue)) throw new Error('ARRAY_VALUE_EXPECTED');
		this.#userStyles = newValue;
		chrome.storage.session.set({
			[_userStylesStoreKey]: newValue
		})
			.catch(console.error);
	}

	get userStyles(): UserStyle[] {
		if (!this.#userStyles) {
			throw new Error('USER_STYLES_NOT_LOADED');
		}
		return this.#userStyles;
	}

	set userStyleStates(newValue: Record<string, boolean>) {
		this.#userStyleStates = newValue;
		chrome.storage.session.set({
			[_userStylesStateStoreKey]: newValue,
		})
			.catch(console.error);
	}

	get userStyleStates(): Record<string, boolean> {
		if (!this.#userStyleStates) {
			throw new Error('USER_STYLES_STATES_NOT_LOADED');
		}
		return this.#userStyleStates;
	}

	set tabData(newValue: Record<string, UserStyleTabData>) {
		this.#tabData = newValue;
		chrome.storage.session.set({
			[_tabStylesStoreKey]: newValue,
		})
			.catch(console.error);
	}

	get tabData(): Record<string, UserStyleTabData> {
		if (!this.#tabData) {
			throw new Error('TAB_DATA_NOT_LOADED');
		}
		return this.#tabData;
	}

	get tabNewData(): UserStyleTabData {
		return {
			injectedStyles: [],
			injectedFromTabStyles: [],
			executedScripts: [],
			matchedStyles: [],
			menus: {},
			customData: {},
		};
	}
}

export let contentStyles: ContentStyles | Promise<ContentStyles> = ContentStyles.load();

function userStyleInjectOpts(userStyle: UserStyle, tabId: number): chrome.scripting.CSSInjection {
	return {
		css: userStyle.css,
		origin: (userStyle.injectAs ?? '').toLowerCase() === 'user' ? 'USER' : 'AUTHOR',
		target: {
			tabId,
			allFrames: userStyle.allFrames ?? false,
		}
	};
}

async function onTabUrl(tab: chrome.tabs.Tab, details: chromeOnCommittedDetails | undefined, forceRemove: boolean): Promise<void> {
	// Exclude iframes & special "tabs"
	if (details && (details.frameId !== 0 || details.tabId < 0)) return;

	const tabId = tab.id;
	if (tabId === undefined) return;

	contentStyles = await contentStyles;

	const pageUrl: string | null = details?.url ?? tab.url ?? null;
	let host: string | null = null;
	if (pageUrl !== null) {
		try {
			host = new URL(pageUrl).hostname;
		} catch {
			// about:blank and other non-parseable URLs have no host to match on
		}
	}
	if (!host || pageUrl === null) {
		console.error(`Could not parse domain url "${pageUrl}"`);
		return;
	}

	const stylesByDomain: Record<string, UserStyle[]> = {};
	for (const userStyle of contentStyles.userStyles) {
		for (const styleDomain of Array.isArray(userStyle.url.domain) ? userStyle.url.domain : [userStyle.url.domain]) {
			const userStyleList = stylesByDomain[styleDomain] ?? [];
			userStyleList.push(userStyle);
			stylesByDomain[styleDomain] = userStyleList;
		}
	}

	const matchedStyles = new Set<UserStyle>([
		...(stylesByDomain[host] ?? []),
		...(stylesByDomain['*'] ?? []),
	]);

	const neededStyles = new Set<string>();
	const tabData = contentStyles.tabData;
	const tabKey = tabId.toString(36);
	const currentTabData = tabData[tabKey] ?? contentStyles.tabNewData;
	tabData[tabKey] = currentTabData;

	const injectFromTab: { fileName: string; css?: string }[] = [];

	currentTabData.matchedStyles = [];
	for (const matchedStyle of matchedStyles) {
		if (matchedStyle.injectAs !== undefined && !supportedInjectAs.includes(matchedStyle.injectAs)) {
			console.error('Unsupported "injectAs" from ' + matchedStyle.fileName);
			continue;
		}
		if (matchedStyle.injectAs === 'adoptedCss' && matchedStyle.allFrames) {
			console.error('Unsupported allFrames with adoptedCss from ' + matchedStyle.fileName);
			continue;
		}
		const injectOpts = userStyleInjectOpts(matchedStyle, tabId);

		let doMatch = true;
		if (!forceRemove && doMatch && matchedStyle.url.startWith !== undefined) {
			if (!pageUrl.startsWith(matchedStyle.url.startWith)) doMatch = false;
		}
		if (!forceRemove && doMatch && matchedStyle.url.endWith !== undefined) {
			if (!pageUrl.endsWith(matchedStyle.url.endWith)) doMatch = false;
		}
		if (!forceRemove && doMatch && matchedStyle.url.regex !== undefined) {
			if (!new RegExp(matchedStyle.url.regex).test(pageUrl)) doMatch = false;
		}

		if (doMatch && !currentTabData.matchedStyles.includes(matchedStyle.fileName)) {
			currentTabData.matchedStyles.push(matchedStyle.fileName);
		}

		let enabled = matchedStyle.enabled;
		if (matchedStyle.fileName in contentStyles.userStyleStates) {
			enabled = contentStyles.userStyleStates[matchedStyle.fileName];
		}
		if (forceRemove || !doMatch || !enabled) {
			const cssIndex = currentTabData.injectedStyles.indexOf(matchedStyle.fileName);
			if (cssIndex >= 0) {
				if (matchedStyle.injectAs === 'adoptedCss') {
					injectFromTab.push({
						fileName: matchedStyle.fileName,
						css: undefined,
					});
				} else {
					chrome.scripting.removeCSS(injectOpts)
						.catch(console.error);
				}
				delete currentTabData.injectedStyles[cssIndex];
			}
			continue;
		}

		neededStyles.add(matchedStyle.fileName);
		if (!currentTabData.injectedStyles.includes(matchedStyle.fileName) || currentTabData.injectedFromTabStyles.includes(matchedStyle.fileName)) {
			if (matchedStyle.injectAs === 'adoptedCss') {
				injectFromTab.push({
					fileName: matchedStyle.fileName,
					css: matchedStyle.css,
				});
			} else {
				chrome.scripting.insertCSS(injectOpts)
					.catch(console.error);
			}
			currentTabData.injectedStyles.push(matchedStyle.fileName);
			currentTabData.injectedFromTabStyles.push(matchedStyle.fileName);
		}
	}

	for (const [i, injectedStyle] of currentTabData.injectedStyles.entries()) {
		if (injectedStyle === undefined) continue;

		if (!neededStyles.has(injectedStyle)) {
			const userStyle = contentStyles.userStyles
				.find(userStyle => userStyle.fileName === injectedStyle);
			if (!userStyle) {
				console.error(`Cannot remove user style "${injectedStyle}" (not found)`);
				continue;
			}

			if (userStyle.injectAs === 'adoptedCss') {
				injectFromTab.push({
					fileName: userStyle.fileName,
					css: undefined,
				});
			} else {
				const userStyleOpts = userStyleInjectOpts(userStyle, tabId);
				chrome.scripting.removeCSS(userStyleOpts)
					.catch(console.error);
			}
			delete currentTabData.injectedStyles[i];
		}
	}

	const action = async () => {
		let result = await chrome.tabs.sendMessage(tabId, {
			id: 'updateInjectedStyles',
			data: injectFromTab,
		});
		let isError = false;
		if (result === undefined) {
			console.warn(`[UserScript] Style from tab ${tabId} : no reply`);
			return null;
		} else if (result && typeof result === 'object' && 'isError' in result) {
			isError = result.isError;
			result = result.response;
		}
		console[isError ? 'error' : 'log'](`[UserScript] Style from tab ${tabId}`, result);
		return result;
	};
	const wait = (ms = 0): Promise<void> => {
		return new Promise(resolve => setTimeout(resolve, ms));
	};

	if (injectFromTab.length) {
		let noReply = false;
		try {
			// In case script already injected, post message directly
			let result: unknown = null;
			for (const attempt of [1, 2, 3]) { // 3 tries
				result = await action();
				if (result !== null) {
					break;
				}
				await wait();
			}
			if (result === null) {
				noReply = true;
			}
		} catch (e) {
			if (/Could not establish connection/i.test((e as any).toString().toLowerCase())) {
				noReply = true;
			} else {
				console.error(e);
			}
		}
		if (noReply) {
			try {
				// Inject script and post message
				const result = await chrome.scripting.executeScript({
					files: ['/js/variousFeatures/contentScripts/injectStyles.js'],
					injectImmediately: true,
					target: { tabId, allFrames: false },
				});
				const receivedResponse = result.some(item => !!item.result);
				if (receivedResponse) {
					await action();
				} else {
					console.error('[UserScript] Style from tab ' + tabId, result);
				}
			} catch (e) {
				console.error(e);
			}
		}
	}

	currentTabData.injectedStyles = currentTabData.injectedStyles
		.filter((value): value is string => value !== undefined);
	tabData[tabKey] = currentTabData;
	contentStyles.tabData = tabData;
}

chrome.webNavigation.onCommitted.addListener(function (details) {
	// Exclude iframes & special "tabs"
	if (details.frameId !== 0 || details.tabId < 0) return;

	(async () => {
		const tab = await chrome.tabs.get(details.tabId)
			.catch(console.error);
		if (!tab) return;
		await onTabUrl(tab, details, false)
			.catch(console.error);
	})()
		.catch(console.error);
});

async function onWebRequestEvent(details: chrome.webRequest.OnHeadersReceivedDetails | chrome.webRequest.OnCompletedDetails): Promise<void> {
	// Exclude iframes & special "tabs"
	if (details.frameId !== 0 || details.tabId < 0) return;

	const _contentStyles = await contentStyles;
	const tabDatas = _contentStyles.tabData;
	const tabData = tabDatas[details.tabId.toString(36)];
	if (!tabData || !tabData.customData) return;

	const requestDetails: StoredRequestDetails = (tabData.customData.requestDetails as any) ?? {
		method: details.method,
		status: details.statusCode,
		timeStamp: details.timeStamp,
	};
	if ('ip' in details && details.ip !== undefined) {
		requestDetails.ip = details.ip;
	}
	if (details.responseHeaders) {
		requestDetails.responseHeaders = (details.responseHeaders as any[]).map(header => {
			return {
				name: header.name,
				value: header.value,
			};
		});
	}
	tabData.customData.requestDetails = requestDetails;
	_contentStyles.tabData = tabDatas;
}

chrome.webRequest.onHeadersReceived.addListener((details) => {
	onWebRequestEvent.call(this, details);
}, webRequestFilter, ['responseHeaders']);
chrome.webRequest.onCompleted.addListener((details) => {
	onWebRequestEvent.call(this, details);
}, webRequestFilter);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
	if (!message || typeof message !== 'object' || sender.id !== chrome.runtime.id) return;

	if (message.id === 'refreshUserStyles') {
		updateStyles()
			.then(response => {
				sendResponse({ isError: false, response });
			})
			.catch(error => {
				sendResponse({ isError: true, response: errorToString(error) });
			});
		return true;
	}

	return;
});

async function updateTabStyles(userStyles: UserStyle[] | null | undefined, forceRemove = false): Promise<void> {
	if (!userStyles || !userStyles.length) {
		console.warn('Empty UserStyle list');
		return;
	}

	const tabs = await chrome.tabs.query({
		windowType: 'normal'
	})
		.catch(console.error);

	for (const tab of tabs ?? []) {
		onTabUrl(tab, undefined, forceRemove)
			.catch(console.error);
	}
}

function normalizeSlashes(path: string): string {
	return path.split(/[/\\]/).join('/');
}

function splitDirnameAndBasename(path: string): { basename: string; dirname: string } {
	const parts = path.split('/');
	const basename = parts.pop() ?? '';
	return {
		basename,
		dirname: parts.join('/'),
	};
}

type UserScriptData = {
	grant?: string[];
	match?: string[];
	excludeMatches?: string[];
	index: number;
	name: string;
	fileName: string;
	splitFilename?: UserStyle['splitFilename'];
	enabled: boolean;
	icon?: string;
	tags: string[];
	script: string;
	allFrames?: boolean;
	sandbox?: chrome.userScripts.ExecutionWorld;
	runAt?: UserScript['runAt'];
};

export async function updateStyles(): Promise<void> {
	const userscripts: IUserscriptJson_resolved[] = ((await getUserscripts()) ?? [])
		.map<IUserscriptJson_resolved>((userscript: IUserscriptJson) => {
			// Make sure to only have / as path separator
			const fileName = normalizeSlashes(userscript.fileName);
			const {dirname, basename} = splitDirnameAndBasename(fileName);

			const newPath: string[] = [];
			if (dirname) newPath.push(dirname);
			newPath.push(userscript.name ?? basename);

			return Object.assign(userscript, {
				fileName,
				dirname,
				sortName: newPath.join('/'),
			});
		});

	const grouped = new Map<string, IUserscriptJson_resolved[]>();
	for (const userscript of userscripts) {
		const tag = userscript.tags.at(0) ?? '_none',
			groupList = grouped.get(tag) ?? [];
		groupList.push(userscript);
		grouped.set(tag, groupList);
	}
	console.debug('[UserScript]', 'updateStyles', Object.fromEntries(grouped.entries()));

	/**
	 * Items not in folder first,
	 * Then sort by fileName (this contains the path)
	 */
	userscripts.sort((a, b) => {
		const aInFolder = a.fileName.includes('/'),
			bInFolder = b.fileName.includes('/');
		if (aInFolder !== bInFolder) return aInFolder ? 1 : -1;
		return a.sortName!.localeCompare(b.sortName!);
	});
	/**
	 * Save current sorting position
	 */
	userscripts.forEach((userscript, index) => {
		userscript.tmpIndex = index;
	});
	/**
	 * Move item that have an index in meta (meta.index starts with 0)
	 */
	userscripts.sort((a, b) => {
		if (typeof a.meta.index === 'boolean') {
			throw new Error('UNEXPECTED_META_INDEX');
		}
		if (typeof b.meta.index === 'boolean') {
			throw new Error('UNEXPECTED_META_INDEX');
		}

		const aIndex = a.meta.index !== undefined ? parseInt(a.meta.index) : a.tmpIndex ?? 0,
			bIndex = b.meta.index !== undefined ? parseInt(b.meta.index) : b.tmpIndex ?? 0;
		if (aIndex === bIndex && a.meta.index !== b.meta.index) {
			if (a.meta.index !== undefined) return -1;
			if (b.meta.index !== undefined) return -1;
		}
		return aIndex - bIndex;
	});
	/**
	 * Remove temporary index
	 */
	userscripts.forEach(userscript => {
		delete userscript.tmpIndex;
	});

	const newUserStyles: UserStyle[] = [],
		newUserScripts: UserScriptData[] = [];
	for (const [index, userscript] of userscripts.entries()) {
		const result = /^(?<baseId>.*)\.user\.(?<ext>\w+)$/.exec(userscript.fileName),
			splitFilename = result?.groups as UserStyle['splitFilename'] | undefined;

		const userscriptMeta = userscript.meta,
			allFrames = typeof userscriptMeta.allFrames === 'boolean' ? userscriptMeta.allFrames : false;

		if (userscript.ext === 'css') {
			let injectAs: UserStyle['injectAs'] = undefined;
			if (userscriptMeta.injectAs === "adoptedCss" || userscriptMeta.injectAs === "author" || userscriptMeta.injectAs === "user") {
				injectAs = userscriptMeta.injectAs;
			} else if (userscriptMeta.injectAs !== undefined) {
				throw new Error(`USERSTYLE_INVALID_INJECT_AS ${userscriptMeta.injectAs}`);
			}

			newUserStyles.push({
				url: {
					// A style without a domain matches nothing; an empty list says that explicitly.
					domain: userscript.domains ?? userscript.meta.domain ?? [],
					startWith: typeof userscriptMeta.startWith === 'string' ? userscriptMeta.startWith : undefined,
					endWith: typeof userscriptMeta.endWith === 'string' ? userscriptMeta.endWith : undefined,
					regex: typeof userscriptMeta.regex === 'string' ? userscriptMeta.regex : undefined,
				},
				index,
				name: userscript.name ?? '',
				fileName: userscript.fileName,
				splitFilename,
				enabled: !userscript.meta.disabled,
				tags: userscript.tags,
				css: userscript.content,
				allFrames: allFrames,
				injectAs: injectAs,
			});
		} else if (userscript.ext === 'js') {
			let sandbox: UserScript['sandbox'] = undefined;
			if (userscriptMeta.sandbox === "MAIN" || userscriptMeta.sandbox === "USER_SCRIPT") {
				sandbox = userscriptMeta.sandbox;
			} else if (userscriptMeta.sandbox !== undefined) {
				throw new Error(`USERSCRIPT_INVALID_SANDBOX ${userscriptMeta.sandbox}`);
			}

			let runAt: UserScript['runAt'] = undefined;
			switch (userscriptMeta['run-at']) {
				case "document_start":
				case "document_idle":
				case "document_end":
				case "panel":
					runAt = userscriptMeta['run-at'];
					break;
				case "document-start":
					runAt = 'document_start';
					break;
				case "document-idle":
					runAt = 'document_idle';
					break;
				case "document-end":
					runAt = 'document_end';
					break;
				default:
					if (userscriptMeta['run-at'] !== undefined) {
						throw new Error(`USERSCRIPT_INVALID_RUN_AT ${userscriptMeta['run-at']}`);
					}
			}

			newUserScripts.push({
				grant: userscript.grant,
				match: userscript.match,
				excludeMatches: userscript.excludeMatches,
				index,
				name: userscript.name ?? '',
				fileName: userscript.fileName,
				splitFilename,
				enabled: !userscript.meta.disabled,
				icon: typeof userscriptMeta.icon === 'string' ? userscriptMeta.icon : undefined,
				tags: userscript.tags,
				script: userscript.content,
				allFrames,
				sandbox,
				runAt,
			});
		}
	}

	(await contentStyles).userStyles = newUserStyles;
	(await contentScripts).userScripts = newUserScripts;
}
