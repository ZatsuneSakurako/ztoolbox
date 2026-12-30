import type {RequestEnvelope,} from './protocol.ts';
import {isNativeToExtensionMessage} from './protocol.js';

export class NativeHostError extends Error {
	readonly code: string;

	constructor(code: string, message: string) {
		super(message);
		this.name = 'NativeHostError';
		this.code = code;
	}
}

interface PendingRequest {
	readonly resolve: (value: unknown) => void;
	readonly reject: (reason: Error) => void;
}

export type baseExtensionToNative = Record<string, {
	payload: any
	reply: any
}>;
export type baseNativeToExtension = Record<string, {
	payload: any
}>;

export class NativeMessagingClient<ExtensionToNative extends baseExtensionToNative, NativeToExtension extends baseNativeToExtension> {
	readonly #port: chrome.runtime.Port;
	readonly #pending = new Map<string, PendingRequest>();
	readonly #listeners = new Map<string, Set<(payload: unknown) => void>>();

	constructor(application: string) {
		this.#port = chrome.runtime.connectNative(application);
		this.#port.onMessage.addListener((message) => this.#receive(message));
		this.#port.onDisconnect.addListener(() => {
			this.#abortAll(
				new NativeHostError(
					'disconnected',
					chrome.runtime.lastError?.message ?? 'native host disconnected',
				),
			);
			this.#receive({
				kind: 'event',
				event: 'host.disconnect',
				payload: {},
			});
		});
	}

	request<Name extends keyof ExtensionToNative & string>(
		event: Name,
		payload: ExtensionToNative[Name]['payload'],
	): Promise<ExtensionToNative[Name]['reply']> {
		const id = crypto.randomUUID();
		const message: RequestEnvelope<Name, ExtensionToNative[Name]['payload']> = {
			kind: 'request',
			id,
			event,
			payload,
		};
		this.#port.postMessage(message);
		return new Promise((resolve, reject) => {
			this.#pending.set(id, {
				resolve: (value) => resolve(value as ExtensionToNative[Name]['reply']),
				reject,
			});
		});
	}

	on<Name extends keyof NativeToExtension & string>(
		event: Name,
		listener: (payload: NativeToExtension[Name]['payload']) => void,
	): () => void {
		const wrapped = (payload: unknown) =>
			listener(payload as NativeToExtension[Name]['payload']);
		const listeners =
			this.#listeners.get(event) ?? new Set<(payload: unknown) => void>();
		listeners.add(wrapped);
		this.#listeners.set(event, listeners);
		return () => {
			listeners.delete(wrapped);
		};
	}

	disconnect(): void {
		this.#port.disconnect();
		this.#abortAll(new NativeHostError('disconnected', 'client disconnected'));
	}

	#receive(message: unknown): void {
		if (!isNativeToExtensionMessage(message)) {
			return;
		}
		if (message.kind === 'event') {
			for (const listener of this.#listeners.get(message.event) ?? []) {
				listener(message.payload);
			}
			return;
		}
		const pending = this.#pending.get(message.id);
		if (pending == null) {
			return;
		}
		this.#pending.delete(message.id);
		if (message.ok) {
			pending.resolve(message.payload);
			return;
		}
		pending.reject(new NativeHostError(message.error.code, message.error.message));
	}

	#abortAll(error: Error): void {
		for (const pending of this.#pending.values()) {
			pending.reject(error);
		}
		this.#pending.clear();
	}
}
