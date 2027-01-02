import * as tabUserStyles from "./tabUserStyles.js";
import {getCurrentTab} from "../utils/getCurrentTab.js";
import {port} from "./panel-port.js";

document.addEventListener('click', e => {
	const elm = (e.target as HTMLElement|null)?.closest('[role="button"]');
	if (!elm) return;

	if (elm.classList.contains('disabled')) {
		e.preventDefault();
		e.stopImmediatePropagation();
	}
});

document.addEventListener('click', async e => {
	const elm = (e.target as HTMLElement|null)?.closest('#refreshUserStyles');
	if (!elm) return;

	chrome.runtime.sendMessage(chrome.runtime.id, {
		id: 'refreshUserStyles',
	})
		.catch(console.error)
		.finally(() => {
			window.close();
		});
});

port.onMessage.addListener(async function onMessage(message) {
	if (!message || typeof message !== 'object') throw new Error('MESSAGE_SHOULD_BE_AN_OBJECT');

	if (message.id === 'isConnected') {
		location.reload();
	}
});

const activeTab = await getCurrentTab();
if (activeTab) {
	tabUserStyles.updateData(activeTab)
		.catch(console.error);
} else {
	console.error('[getCurrentTab]', activeTab);
}
