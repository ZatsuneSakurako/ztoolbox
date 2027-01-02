(async () => {
	const injectedStyles = new Map<string, CSSStyleSheet>();

	const upsertStyle = async (fileName:string, css:string): Promise<CSSStyleSheet|undefined> => {
		const currentItem = injectedStyles.get(fileName);
		if (css === undefined) {
			if (currentItem === undefined) return;
			currentItem.disabled = true;
			return currentItem.replace('');
		} else if (currentItem !== undefined) {
            currentItem.disabled = false;
			return currentItem.replace(css);
		} else {
			const styleSheet = new CSSStyleSheet();
			injectedStyles.set(fileName, styleSheet);

			if ('wrappedJSObject' in document) {
				const sheets = (document.wrappedJSObject as any).adoptedStyleSheets.slice();
				sheets.push(styleSheet);
				(document.wrappedJSObject as any).adoptedStyleSheets = sheets;
			} else {
				document.adoptedStyleSheets.push(styleSheet);
			}

			styleSheet.disabled = false;
			return styleSheet.replace(css);
		}
	}

	chrome.runtime.onMessage.addListener(function onMessage(message, sender, sendResponse) {
		console.log(message, sender);
		if (sender.id !== chrome.runtime.id || !message || typeof message !== 'object') return;
		if (message.id !== 'updateInjectedStyles') return;

		if (!Array.isArray(message.data)) {
			sendResponse({ response: 'DATA_SHOULD_BE_ARRAY', isError: true });
			return;
		}

		/**
		 *
		 * @type {Promise<any>[]}
		 */
		const promises = [];
		try {
			for (let item of message.data) {
				promises.push((async () => {
					await upsertStyle(item.fileName, item.css);
					return item.fileName;
				})().catch(console.error));
			}

			Promise.allSettled(promises)
					.then(results => {
						sendResponse({ response: results, isError: false });
					})
					.catch(e => {
						sendResponse({ response: e.toString(), isError: true });
					});
		} catch (e) {
			console.error(e);
			sendResponse({ response: `${e}`, isError: true });
		}
	});
})().catch(console.error);
true;
