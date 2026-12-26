function getIcon(): string|undefined {
	const manifestIcons = chrome.runtime.getManifest().icons;
	let iconSize:string|undefined = undefined;
	if (manifestIcons.hasOwnProperty("128")) {
		iconSize = "128";
	} else if (manifestIcons.hasOwnProperty("96")) {
		iconSize = "96";
	} else if (manifestIcons.hasOwnProperty("64")) {
		iconSize = "64";
	} else if (manifestIcons.hasOwnProperty("48")) {
		iconSize = "48";
	} else if (manifestIcons.hasOwnProperty("32")) {
		iconSize = "32";
	}
	return iconSize !== undefined ? manifestIcons[iconSize] : undefined;
}

type NotificationOptions = { id: string } & Exclude<Parameters<typeof chrome.notifications.create>[0], undefined>;

/**
 *
 * @see https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/notifications/NotificationOptions
 */
export function getBasicNotificationOptions(options: {id?: string, title?: string, message:string, contextMessage?: string, iconUrl?: string}): NotificationOptions {
	const notificationOpts: NotificationOptions = {
		type: 'basic',
		id: options.id ?? crypto.randomUUID(),
		iconUrl: typeof options.iconUrl === 'string' && !!options.iconUrl ? options.iconUrl : undefined,
		message: typeof options.message === 'string' && !!options.message ? options.message : undefined,
	};
	if (!notificationOpts.iconUrl || typeof notificationOpts.iconUrl !== "string" || notificationOpts.iconUrl === "") {
		const iconUrl = getIcon();
		if (iconUrl !== undefined) {
			notificationOpts.iconUrl = iconUrl;
		}
	}
	if (!notificationOpts.title || typeof notificationOpts.title !== 'string') {
		notificationOpts.title = chrome.runtime.getManifest().name;
	}
	if (!notificationOpts.contextMessage || typeof notificationOpts.contextMessage !== 'string') {
		notificationOpts.contextMessage = chrome.runtime.getManifest().name;
	}
	return notificationOpts;
}
