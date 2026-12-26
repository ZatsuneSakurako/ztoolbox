/**
 * A context-menu command registered by a userscript.
 */
export interface ZMenuCommand {
	/** Command id (`data-userscript-menu-command`). */
	id: string;
	/** Visible label. */
	name: string;
	/** Tooltip; falls back to `name`. */
	title?: string;
	/** Script that registered the command. */
	fileName?: string;
	/** Material symbol name, or an `https://` image URL. */
	icon?: string;
	/** Keyboard access key. */
	accessKey?: string;
	/** Close the menu after click. Default: true. */
	autoClose?: boolean;
	/** Render icon without label text. Default: false. */
	iconOnly?: boolean;
}

/**
 * The `data` object attached to a list entry.
 * Like in the original template (`not item.data`), any falsy value
 * (false, null, undefined…) renders the "Aucun style" empty state.
 */
export interface ZItemData {
	id: string | number;
	fileName?: string;
	enabled?: boolean | null;
	/** True → user style (CSS). */
	isCss?: boolean;
	/** True → userscript (JS). */
	isScript?: boolean;
	tags?: string[];
	isScriptExecuted?: boolean | null;
	menuCommands?: ZMenuCommand[];
}

/**
 * One list entry, as consumed by the components.
 */
export interface ZEntry {
	/** Override text shown in the row title. */
	title?: string | null;
	/** Falsy → "Aucun style" empty state. */
	data?: ZItemData | false | null;
}

/** Src of the CSS logo icon (extension-internal asset). */
const CSS_LOGO_SRC = '/assets/img/Official_CSS_Logo.svg';

/** Src of the JS logo icon (extension-internal asset). */
const JS_LOGO_SRC = '/assets/img/JavaScript-logo.png';

/** Text shown when an entry has no data. */
const EMPTY_ITEM_LABEL = 'Aucun style';

/** Material glyph used when a menu command has no icon. */
const DEFAULT_MENU_ICON = 'manufacturing';

/** Non-breaking space used in the spacer label. */
const NO_BREAK_SPACE = '\u00A0';

/**
 * Creates an element, sets class and text content.
 */
function elt<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	className?: string,
	text?: string,
): HTMLElementTagNameMap[K] {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

/**
 * Sets an attribute only when the value is defined.
 */
function setAttributeIfDefined(element: Element, name: string, value?: string | null): void {
	if (value !== undefined && value !== null) element.setAttribute(name, value);
}

/**
 * Appends a lazily-loaded `<img>` icon.
 * `src` must be a static, extension-internal asset URL.
 */
function appendImageIcon(parent: HTMLElement, src: string, alt: string): void {
	const img = document.createElement('img');
	img.className = 'icon';
	img.src = src;
	img.alt = alt;
	img.loading = 'lazy';
	parent.append(img);
}

/**
 * Does this command belong to the given item?
 * Mirrors the template test `menuItem.fileName === item.data.fileName`,
 * including its quirk: `undefined === undefined` counts as a match.
 * Replace with `cmd?.fileName != null && cmd.fileName === data?.fileName`
 * if stricter semantics are wanted.
 */
function belongsToItem(
	command: ZMenuCommand | null | undefined,
	itemData: ZItemData | null | undefined,
): boolean {
	return command?.fileName === itemData?.fileName;
}

/**
 * Commands of `itemData` that will be rendered as menu buttons.
 */
function commandsFor(itemData: ZItemData | null | undefined): ZMenuCommand[] {
	return (itemData?.menuCommands ?? []).filter((cmd) => belongsToItem(cmd, itemData));
}

export class ZPanelItem extends HTMLElement {
	#entry: ZEntry | null = null;

	constructor() {
		super();
	}

	/**
	 * Builds a `<z-panel-item>` row for one entry (append-style usage).
	 */
	static build(entry: ZEntry): ZPanelItem {
		const row = document.createElement('z-panel-item') as ZPanelItem;
		row.item = entry;
		return row;
	}

	/**
	 * Replaces the whole row content with the given entry.
	 * Falsy data (`false`, `null`, `undefined`) is normalized to the
	 * empty state, matching the template's `not item.data`.
	 * The host class list is refreshed with the template wrapper's
	 * `fui-list-item …` classes.
	 */
	set item(entry: ZEntry | null) {
		this.#entry = entry ?? null;
		this.#render();
	}

	/**
	 * Currently assigned entry.
	 */
	get item(): ZEntry | null {
		return this.#entry;
	}

	/**
	 * Rebuilds the row content on the host element itself:
	 *   <z-panel-item class="fui-list-item {type}{flags}">
	 *     [checkbox | empty icon]
	 *     <label class="title"> … </label>
	 *     [<div class="data"> … </div>]
	 *   </z-panel-item>
	 */
	#render(): void {
		this.replaceChildren();

		const data = this.#entry?.data || null;
		const isExecuted = data?.isScriptExecuted === true;
		const hasMenu = commandsFor(data).length > 0;

		// The template dereferences `data` unconditionally, so the empty
		// state has to survive without it — see the non-null assertions below.
		this.setAttribute('name', `${data!.isCss ? 'userStyle' : 'userScript'}-${data!.id}`);
		this.className = '';
		this.classList.add(...this.#computeItemClass(data, isExecuted, hasMenu));
		if (data!.enabled !== null) {
			this.append(data ? this.#buildCheckbox(data) : this.#buildEmptyIcon());
		}
		this.append(this.#buildTitle(data, isExecuted));
		if (hasMenu) this.append(this.#buildMenuPanel(data, isExecuted));
	}

	/**
	 * Class list, in template order: base + type + is-executed + no-data.
	 */
	#computeItemClass(data: ZItemData | null, isExecuted: boolean, hasMenu: boolean): string[] {
		const type = data?.isCss ? 'userStyle' : 'userScript';
		return [
			'fui-list-item',
			type,
			isExecuted && 'is-executed',
			!hasMenu && 'no-data',
		].filter((item): item is string => !!item);
	}

	/**
	 * The enable/disable checkbox bound to the entry.
	 */
	#buildCheckbox(data: ZItemData): HTMLInputElement {
		const checkbox = document.createElement('input');
		checkbox.type = 'checkbox';
		checkbox.name = `${data.isCss ? 'userStyle' : 'userScript'}-${data.id}`;
		checkbox.value = data.fileName ?? '';
		checkbox.id = data.id.toString();
		checkbox.checked = data.enabled === true;
		return checkbox;
	}

	/**
	 * Empty-state icon shown when the entry has no data.
	 */
	#buildEmptyIcon(): HTMLElement {
		return elt('span', 'icon material-symbols-outlined', 'tab');
	}

	/**
	 * Row title: label with tooltip, warning mark, type icons and text.
	 */
	#buildTitle(data: ZItemData | null, isExecuted: boolean): HTMLLabelElement {
		const title = elt('label', 'title ellipse');

		if (data) {
			title.htmlFor = data.id.toString();
			title.title = this.#computeTooltip(data) ?? '';
			if (data.isScript && !isExecuted) title.append(this.#buildWarningMark(data));
			this.#addTypeIcons(title, data);
		}
		this.#addTitleText(title, data);

		return title;
	}

	/**
	 * Tooltip text: "Tag : a" or "Tags : a, b"; undefined without tags.
	 */
	#computeTooltip(data: ZItemData | null): string | undefined {
		const tags = data?.tags ?? [];
		if (tags.length === 0) return undefined;
		const noun = tags.length > 1 ? 'Tags' : 'Tag';
		return `${noun} : ${tags.join(', ')}`;
	}

	/**
	 * Warning glyph span for unexecuted scripts (empty glyph when disabled).
	 */
	#buildWarningMark(data: ZItemData): HTMLElement {
		const glyph = data.enabled ? 'warning' : '';
		return elt('span', 'float-left material-symbols-outlined', glyph);
	}

	/**
	 * Adds the CSS and/or JS logo images depending on entry type.
	 */
	#addTypeIcons(title: HTMLLabelElement, data: ZItemData): void {
		if (data.isCss) appendImageIcon(title, CSS_LOGO_SRC, 'css');
		if (data.isScript) appendImageIcon(title, JS_LOGO_SRC, 'js');
	}

	/**
	 * Adds the title text: entry override, or "Aucun style" when no data.
	 */
	#addTitleText(title: HTMLLabelElement, data: ZItemData | null): void {
		const overrideText = this.#entry?.title;
		const text = overrideText ?? (data ? undefined : EMPTY_ITEM_LABEL);
		if (text !== undefined) title.append(document.createTextNode(text));
	}

	/**
	 * `<div class="data">` — menu list when executed, spacer label otherwise.
	 */
	#buildMenuPanel(data: ZItemData | null, isExecuted: boolean): HTMLElement {
		const panel = elt('div', 'data');
		panel.append(isExecuted ? this.#buildMenuList(data) : this.#buildSpacerLabel(data));
		return panel;
	}

	/**
	 * `<ul class="data-list">` with one button per matching command.
	 */
	#buildMenuList(data: ZItemData | null): HTMLUListElement {
		const list = elt('ul', 'data-list');
		for (const command of commandsFor(data)) {
			const cell = elt('li', 'data-list-item');
			cell.append(buildMenuButton(command, data?.fileName));
			list.append(cell);
		}
		return list;
	}

	/**
	 * Spacer label (`&nbsp;`) emitted when the script is not executed.
	 */
	#buildSpacerLabel(data: ZItemData | null): HTMLLabelElement {
		const spacer = elt('label', 'd-block', NO_BREAK_SPACE);
		if (data) spacer.htmlFor = data.id.toString();
		return spacer;
	}
}

/**
 * Builds one `<button>` for a menu command.
 * Free function: it depends only on its arguments.
 */
function buildMenuButton(command: ZMenuCommand, fileName?: string): HTMLButtonElement {
	const button = document.createElement('button');
	button.className = command.iconOnly ? 'ellipse icon-only' : 'ellipse';
	button.dataset.target = fileName ?? '';
	button.dataset.userscriptMenuCommand = command.id;
	button.title = command.title || command.name;
	setAttributeIfDefined(button, 'accesskey', command.accessKey);

	// Template default: auto-close unless explicitly disabled.
	if (command.autoClose !== false) button.dataset.userscriptAutoClose = '';

	appendIconToButton(button, command);
	if (!command.iconOnly) button.append(document.createTextNode(command.name));

	return button;
}

/**
 * Adds the command's icon to the button: remote icons (https://…) become
 * `<img>`, local names become material glyph spans.
 */
function appendIconToButton(button: HTMLButtonElement, command: ZMenuCommand): void {
	if (typeof command.icon === 'string' && /^(https:\/\/|data:image\/)/.test(command.icon)) {
		appendImageIcon(button, command.icon, '');
	} else {
		const glyph = command.icon || DEFAULT_MENU_ICON;
		button.append(elt('span', 'icon material-symbols-outlined', glyph));
	}
}

customElements.define('z-panel-item', ZPanelItem);
