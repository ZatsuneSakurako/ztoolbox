import {IUserscriptJson} from "../classes/bo/userscript.js";

export interface IUserscriptJson_resolved extends IUserscriptJson {
	dirname?: string;
	sortName?: string;
	tmpIndex?: number;
}



/** Matching settings for a user style's URL target. */
export interface UserStyleUrl {
	domain: string | string[];
	regex?: string;
	startWith?: string;
	endWith?: string;
}

/** The filename minus extension, plus the extension. */
export interface SplitFilename {
	baseId: string;
	ext: string;
}

export interface UserStyle {
	url: UserStyleUrl;
	index: number;
	name: string;
	fileName: string;
	splitFilename?: SplitFilename;
	enabled: boolean;
	tags: string[];
	allFrames?: boolean;
	injectAs?: 'user' | 'author' | 'adoptedCss';
	css: string;
}

export interface UserStyleTabData {
	executedScripts: string[];
	matchedStyles: string[];
	injectedStyles: string[];
	injectedFromTabStyles: string[];
	menus: Record<string, RegisterMenuCommand>;
	customData: Record<string, unknown>;
}

export interface UserScript {
	index: number;
	name: string;
	fileName: string;
	splitFilename?: SplitFilename;
	enabled: boolean;
	icon?: string;
	tags: string[];
	script: string;
	runAt?: chrome.extensionTypes.RunAt | 'panel';
	grant?: string[];
	match?: string[];
	excludeMatches?: string[];
	allFrames?: boolean;
	sandbox?: chrome.userScripts.ExecutionWorld;
}

/** A menu command as persisted in the tab data. All fields are optional. */
export interface RegisterMenuCommand {
	id?: number | string;
	name?: string;
	fileName?: string;
	accessKey?: string;
	autoClose?: boolean;
	icon?: string;
	iconOnly?: boolean;
	title?: string;
	order?: number;
}
