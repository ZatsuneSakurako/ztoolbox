import {baseExtensionToNative, baseNativeToExtension} from "./client.js";

export type RequestName<ExtensionToNative extends baseExtensionToNative> = keyof ExtensionToNative & string;
export type EventName<NativeToExtension extends baseNativeToExtension> = keyof NativeToExtension & string;
export type RequestId = string;

export type HostErrorCode =
	| 'invalid_json'
	| 'invalid_envelope'
	| 'unknown_event'
	| 'handler_failed';

export interface HostError {
	code: HostErrorCode;
	message: string;
}

export interface RequestEnvelope<Name extends string, Payload> {
	kind: 'request';
	id: RequestId;
	event: Name;
	payload: Payload;
}

export interface ResponseEnvelope<Name extends string, Reply> {
	kind: 'response';
	id: RequestId;
	event: Name;
	ok: true;
	payload: Reply;
}

export interface FailureEnvelope<Name extends string> {
	kind: 'response';
	id: RequestId;
	event: Name;
	ok: false;
	error: HostError;
}

export interface EventEnvelope<Name extends string, Payload> {
	kind: 'event';
	event: Name;
	payload: Payload;
}

/** Everything the extension may send. */
export type NativeRequest<ExtensionToNative extends baseExtensionToNative> = {
	[Name in RequestName<ExtensionToNative>]: RequestEnvelope<Name, ExtensionToNative[Name]['payload']>;
}[RequestName<ExtensionToNative>];

/** Everything the host may send back for a request. */
export type NativeResponse<ExtensionToNative extends baseExtensionToNative> = {
	[Name in RequestName<ExtensionToNative>]:
	| ResponseEnvelope<Name, ExtensionToNative[Name]['reply']>
	| FailureEnvelope<Name>;
}[RequestName<ExtensionToNative>];

/** Everything the host may push on its own. */
export type NativeEvent<NativeToExtension extends baseNativeToExtension> = {
	[Name in EventName<NativeToExtension>]: EventEnvelope<Name, NativeToExtension[Name]['payload']>;
}[EventName<NativeToExtension>];

export type NativeToExtensionMessage<ExtensionToNative extends baseExtensionToNative, NativeToExtension extends baseNativeToExtension> = NativeResponse<ExtensionToNative> | NativeEvent<NativeToExtension>;

export function isNativeRequest<ExtensionToNative extends baseExtensionToNative>(value: unknown): value is NativeRequest<ExtensionToNative> {
	if (typeof value !== 'object' || value == null) {
		return false;
	}
	const candidate = value as { kind?: unknown; id?: unknown; event?: unknown };
	return (
		candidate.kind === 'request' &&
		typeof candidate.id === 'string' &&
		typeof candidate.event === 'string'
	);
}

export function isNativeToExtensionMessage<ExtensionToNative extends baseExtensionToNative, NativeToExtension extends baseNativeToExtension>(value: unknown): value is NativeToExtensionMessage<ExtensionToNative, NativeToExtension> {
	if (typeof value !== 'object' || value == null) {
		return false;
	}
	const candidate = value as { kind?: unknown };
	return candidate.kind === 'event' || candidate.kind === 'response';
}
