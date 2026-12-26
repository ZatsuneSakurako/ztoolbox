import {
	_tabStylesStoreKey,
	_userScriptsStateStoreKey,
	_userScriptsStoreKey,
	_userStylesStateStoreKey,
	_userStylesStoreKey,
} from "../constants.js";
import {ZPanelItem} from "./ZPanelItem.js";
import type {ZMenuCommand, ZEntry} from "./ZPanelItem.js";
import {matchesChromePattern} from "../matchesChromePattern.js";
import {getCurrentTab} from "../utils/getCurrentTab.js";
import {port} from "./panel-port.js";
import type {UserScript, UserStyle} from "../variousFeatures/types.js";

const idTabUserStyles = 'idTabUserStyles';

/** A menu command as stored in the per-tab `menus` map, with its sort order. */
type TabMenuEntry = ZMenuCommand & { order: number };

/** Per-tab data stored under `_tabStylesStoreKey`, keyed by `tab.id.toString(36)`. */
interface TabStylesData {
	matchedStyles?: string[];
	menus?: Record<string, TabMenuEntry>;
	executedScripts?: string[];
}

/** Shape of one socket entry returned by the background `getSocketsData` message. */
interface SocketData {
	browserName: string;
	tabData?: {
		name?: string;
		faviconUrl?: string;
	};
}

export interface GetTabUserStylesResult {
	userStyles: UserStyle[];
	executedScripts: Set<string>;
	userScripts: UserScript[];
	menus: Record<string, TabMenuEntry>;
}

/**
 * Collects the styles/scripts that match the given tab, merged with the
 * session-persisted enabled states and the per-tab execution data.
 */
async function getTabUserStyles(tab: chrome.tabs.Tab): Promise<GetTabUserStylesResult> {
	const result = await chrome.storage.session.get([
		_userStylesStoreKey,
		_tabStylesStoreKey,
		_userStylesStateStoreKey,
		_userScriptsStoreKey,
		_userScriptsStateStoreKey,
	])
		.catch(console.error) as Record<string, any> | undefined;
	if (!result || !(_userStylesStoreKey in result) || !Array.isArray(result[_userStylesStoreKey])) {
		return {
			userStyles: [],
			executedScripts: new Set(),
			userScripts: [],
			menus: {},
		};
	}

	const userStyles: UserStyle[] = result[_userStylesStoreKey];
	const userScripts: UserScript[] = result[_userScriptsStoreKey];

	let matchedStyles: string[] | undefined = undefined;
	let executedScripts = new Set<string>();
	let menus: Record<string, TabMenuEntry> = {};
	try {
		const tabData: TabStylesData = result[_tabStylesStoreKey][tab.id!.toString(36)];
		matchedStyles = tabData.matchedStyles;
		menus = tabData.menus ?? {};
		executedScripts = new Set(tabData.executedScripts ?? []);
	} catch (e) {
		console.error(e);
	}

	let userStyleStates: Record<string, boolean> | undefined = undefined;
	try {
		userStyleStates = result[_userStylesStateStoreKey];
	} catch (e) {
		console.error(e);
	}

	let userScriptStates: Record<string, boolean> | undefined = undefined;
	try {
		userScriptStates = result[_userScriptsStateStoreKey];
	} catch (e) {
		console.error(e);
	}

	return {
		userStyles: userStyles.filter(userStyle => {
			if (userStyleStates !== undefined && userStyle.fileName in userStyleStates) {
				userStyle.enabled = userStyleStates[userStyle.fileName];
			}
			return !!matchedStyles && matchedStyles.includes(userStyle.fileName);
		}),
		executedScripts,
		userScripts: userScripts.filter(userScript => {
			let matched = false;
			if (!tab.url) return false;

			if (userScriptStates !== undefined && userScript.fileName in userScriptStates) {
				userScript.enabled = userScriptStates[userScript.fileName];
			}

			if (Array.isArray(userScript.match)) {
				for (const match of userScript.match) {
					if (matchesChromePattern(tab.url, match)) {
						matched = true;
						break;
					}
				}
			}
			if (matched && Array.isArray(userScript.excludeMatches)) {
				for (const match of userScript.excludeMatches) {
					if (matchesChromePattern(tab.url, match)) {
						matched = false;
						break;
					}
				}
			}
			return matched;
		}),
		menus,
	};
}

let currentTab: chrome.tabs.Tab | null = null;

/**
 * Maps one user style/script to the entry shape consumed by `<z-panel-item>`.
 */
function userScriptToRenderData(
	userStyle: UserStyle | UserScript,
	tabData: GetTabUserStylesResult,
): ZEntry {
	let menuCommands: ZMenuCommand[] = [];
	let isScriptExecuted: boolean | undefined = undefined;
	let icon: string | undefined = undefined;

	if ('script' in userStyle) {
		menuCommands = Array.from(Object.values(tabData.menus))
			.sort((a, b) => {
				if (a.order === b.order) return 0;
				return a.order > b.order ? 1 : -1;
			});
		isScriptExecuted = tabData.executedScripts.has(userStyle.fileName);
		icon = userStyle.icon;
	}

	return {
		title: userStyle.name,
		data: {
			id: userStyle.fileName, // shouldn't find 2 identical file names
			enabled: userStyle.enabled,
			runAt: 'runAt' in userStyle ? userStyle.runAt : undefined,
			icon,
			fileName: userStyle.fileName,
			tags: userStyle.tags,
			menuCommands,
			isScriptExecuted,
			isCss: 'css' in userStyle,
			isScript: 'script' in userStyle,
		} as ZEntry['data'],
	};
}

// The element is part of the panel template.
const $tabUserStyles = document.querySelector<HTMLElement>(`#${idTabUserStyles}`) as HTMLElement;

export async function updateData(activeTab: chrome.tabs.Tab): Promise<void> {
	currentTab = activeTab;
	const dataPromise = getTabUserStyles(activeTab);

	$tabUserStyles.replaceChildren();

	if (!activeTab) {
		return;
	}

	try {
		const socketsData = new Map<string, SocketData>(Object.entries(
			(await chrome.runtime.sendMessage(chrome.runtime.id, {
				id: 'getSocketsData',
				data: {},
			})) ?? [],
		) as [string, SocketData][]);

		const menuCommands: ZMenuCommand[] = [];
		for (const [socketId, data] of socketsData) {
			menuCommands.push({
				id: 'tabMover_' + socketId,
				name: data.tabData?.name ?? data.browserName,
				title: data.tabData?.name ? data.browserName : undefined,
				fileName: '_tabMover',
				autoClose: true,
				icon: data.tabData?.faviconUrl ?? 'web',
			});
		}

		if (menuCommands.length > 0) {
			$tabUserStyles.append(ZPanelItem.build({
				title: 'Tab mover',
				data: {
					id: 'tabMover',
					fileName: '_tabMover',
					enabled: null,
					isScriptExecuted: true,
					menuCommands,
				},
			}));
		}
	} catch (e) {
		console.error(e);
	}

	const tabData = await dataPromise;
	if (!tabData.userStyles.length && !tabData.userScripts.length) {
		$tabUserStyles.append(ZPanelItem.build({
			title: activeTab.title,
			data: false,
		}));
		return;
	}

	const tabDataList: (UserStyle | UserScript)[] = [...tabData.userStyles, ...tabData.userScripts]
		.sort((a, b) => {
			if (a.enabled !== b.enabled) return b.enabled ? 1 : -1;
			return a.index - b.index;
		});

	for (const userStyle of tabDataList) {
		$tabUserStyles.append(ZPanelItem.build(userScriptToRenderData(userStyle, tabData)));

		if ('script' in userStyle && userStyle.enabled) {
			if (tabData.executedScripts.has(userStyle.fileName)) {
				chrome.runtime.sendMessage(chrome.runtime.id, {
					id: 'user_script_panel_event',
					data: {
						target: userStyle.fileName,
						tabId: activeTab.id,
						eventName: `panelOpened`,
						eventData: {},
					},
				}).catch(console.error);
			} else if (userStyle.runAt === 'panel') {
				await chrome.runtime.sendMessage(chrome.runtime.id, {
					id: 'userscript_manual_execute',
					data: {
						target: userStyle.fileName,
						tabId: activeTab.id,
					},
				})
					.then(result => {
						console.log('[UserScript] ' + userStyle.fileName, result);
					})
					.catch(console.error);
			}
		}
	}
}

/**
 * Debounce `func` while keeping every argument list it was called with,
 * delivering them as separate arguments to the trailing call.
 */
function debounceWithArgumentPreserving<Args extends any[]>(
	func: (this: unknown, ...calls: Args[]) => void,
	wait: number,
): (...args: Args) => void {
	let timeout: ReturnType<typeof setTimeout> | undefined;
	const argsCalled: Args[] = [];
	return function (this: unknown, ...args: Args): void {
		clearTimeout(timeout);
		argsCalled.push(args);
		timeout = setTimeout(() => {
			const newArgs = argsCalled.splice(0, argsCalled.length);
			func.apply(this, newArgs);
		}, wait);
	};
}

const onUserScriptUpdate = debounceWithArgumentPreserving<[string]>(async function onUserScriptUpdate(...args: [string][]) {
	const tabData = await getTabUserStyles(currentTab!);
	const userScriptIds = new Set<string>();
	for (const [userScriptId] of args) {
		userScriptIds.add(userScriptId[0]);
		tabData.executedScripts.add(userScriptId[0]);
	}

	for (const userScriptId of userScriptIds) {
		const targetUserScript = tabData.userScripts.find(userscript =>
			userscript.fileName === userScriptId,
		);

		if (!targetUserScript) {
			throw new Error(`[UserScript] ${userScriptId} not found`);
		}

		const $target = $tabUserStyles.children.namedItem(
			`userScript-${targetUserScript.fileName}`,
		) as ZPanelItem | null;
		if (!$target) {
			console.error(`Item not found "userScript-${targetUserScript.fileName}"`);
			continue;
		}
		$target.item = userScriptToRenderData(targetUserScript, tabData);
	}
}, 100);

port.onMessage.addListener(async function onMessage(message: unknown) {
	if (!message || typeof message !== 'object') throw new Error('MESSAGE_SHOULD_BE_AN_OBJECT');

	const {id, data} = message as {
		id?: string;
		data?: { tabId?: number; userScriptId: string; reason: string };
	};

	if (id !== 'main_has_userScriptUpdate') return;
	if (!data || !currentTab || data.tabId !== currentTab.id) return;

	console.log(`[UserScript] Updating ${data.userScriptId} with reason : ${data.reason}`);
	onUserScriptUpdate(data.userScriptId);
});

document.addEventListener('click', function (ev) {
	if (!(ev.target instanceof Element)) return;
	const element = ev.target.closest<HTMLElement>('[data-userscript-menu-command]');
	if (!element) return;

	ev.preventDefault();
	ev.stopImmediatePropagation();

	const target = element.dataset.target;
	const eventName = element.dataset.userscriptMenuCommand;
	if (!target || !eventName) return;

	console.log(eventName, target, element.dataset.userscriptAutoClose !== undefined);

	if (eventName.startsWith('tabMover_')) {
		console.trace(eventName);
		(async () => {
			const tab = await getCurrentTab();
			if (!tab) return;

			await chrome.runtime.sendMessage(chrome.runtime.id, {
				id: 'openUrlNative',
				data: {
					socketId: eventName.replace(/^tabMover_/i, ''),
					tabId: tab.id,
					url: tab.url,
				},
			});
		})().catch(console.error);
		return;
	}

	(async () => {
		try {
			const response = await userScriptSendEvent(eventName, target, {
				shiftKey: ev.shiftKey,
				altKey: ev.altKey,
				ctrlKey: ev.ctrlKey,
			});

			if (response && Array.isArray(response.data)) {
				for (const responseItem of response.data) {
					for (const [key, data] of Object.entries(
						responseItem as Record<string, [Blob, { mimetype: string }]>,
				)) {
						switch (key) {
							case 'setClipboard': {
								const clipboardItem = new ClipboardItem({
									[data[1].mimetype]: data[0],
								});
								await navigator.clipboard.write([clipboardItem]);
								break;
							}
							default:
								console.error(`userScriptSendEvent unexpected response ${JSON.stringify(response)}`);
								break;
						}
					}
				}
			} else {
				throw new Error(`userScriptSendEvent unexpected response ${JSON.stringify(response)}`);
			}
		} catch (e) {
			console.error(e);
		}

		if (element.dataset.userscriptAutoClose !== undefined) {
			window.close();
		}
	})().catch(console.error);
});

/** Forwards a menu-command event from the panel to the tab's userscript. */
async function userScriptSendEvent(
	eventName: string,
	target: string,
	eventData: { shiftKey: boolean; altKey: boolean; ctrlKey: boolean },
	tab?: chrome.tabs.Tab,
) {
	if (!tab) tab = await getCurrentTab();
	console.info('Sending to tab ', tab, 'the event', eventName, 'for ', target);

	return await chrome.runtime.sendMessage(chrome.runtime.id, {
		id: 'user_script_panel_event',
		data: {
			target: target,
			tabId: tab?.id,
			eventName: `menuCommand-${eventName}`,
			eventData,
		},
	});
}

/**
 * Persists the enabled state of one style/script in the session store.
 * The state store is picked from the file extension: `.ts`/`.js` → scripts.
 */
async function setUserScriptStates(userScriptFileName: string, newState: boolean): Promise<void> {
	const userStateStoreKey = /\.(?:ts|js)$/.test(userScriptFileName)
		? _userScriptsStateStoreKey
		: _userStylesStateStoreKey;

	const result = (await chrome.storage.session.get(userStateStoreKey).catch(console.error)) ?? {};
	const state: Record<string, boolean> = result[userStateStoreKey] ?? {};
	state[userScriptFileName] = newState;

	await chrome.storage.session.set({
		[userStateStoreKey]: state,
	});
}

document.addEventListener('change', function (ev) {
	if (!(ev.target instanceof Element)) return;
	const element = ev.target.closest<HTMLInputElement>('input[type="checkbox"][name^="userStyle-"]');
	if (!element) return;

	setUserScriptStates(element.value, element.checked)
		.catch(console.error);
});
