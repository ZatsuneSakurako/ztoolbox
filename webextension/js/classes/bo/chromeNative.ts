import {RandomJsonData} from "./settings.js";
import {IUserscriptJson} from "./userscript.js";

export type SocketMessage<T> = {error: false} & {result: T} | {error: true|string};
export type ResponseCallback<T> = (response:SocketMessage<T>) => void;

export type preferenceData = { id: string, value: undefined|RandomJsonData };

export interface ServerToClientEvents {
	'ws open'(data: SocketMessage<{ connected: string }>): void
	updateAvailableUpdate(isUpdateAvailable:boolean): void
	log(...data: any[]): void
	ping(cb: ResponseCallback<'pong'>): void
	onSettingUpdate(preference: {
		id: preferenceData['id'],
		oldValue: preferenceData['value'],
		newValue: preferenceData['value']
	}): void
	onUpdateSocketsData(socketsData: Record<string, IChromeExtensionData & { id: string }>): void
	openUrl(url:string, cb: ResponseCallback<boolean>): void
	userScriptDataUpdated(fileName:string, newData:Record<string, any>):void
	closeActiveUrl(url:string): void
}

export interface ClientToServerEvents {
	getPreference(id: string, cb: ResponseCallback<preferenceData>): void
	getPreferences(ids: string[], cb: ResponseCallback<preferenceData[]>): void
	ping(cb: ResponseCallback<'pong'>): void
	openUrl(socketId:string, url: string, cb: ResponseCallback<boolean>): void
	updateSocketData(data: Partial<IChromeExtensionData>): void
	getUserscripts(cb: ResponseCallback<IUserscriptJson[]>): void
}
export interface InterServerEvents {}

export interface SocketData extends IChromeExtensionData {
}

export interface IChromeExtensionData {
	browserName: string
	userAgent: string
	extensionId: string
	tabData?: {
		name: string
		faviconUrl?: string
		statusCode?: number

		url?: string
		domain?: string
		ip?: string
		ipMore?: string | false
		pageRating?: string[]
		useBlur?: boolean
	} | null
}
