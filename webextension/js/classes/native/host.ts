import {encodeFrame, takeFrames} from './framing.js';
import {type HostErrorCode, isNativeRequest} from './protocol.js';

type RequestShape = { payload: unknown; reply: unknown };
type EventShape = { payload: unknown };

type RequestHandler<Payload, Reply> = (payload: Payload) => Reply | Promise<Reply>;

function describeError(error: unknown): string {
	if (error instanceof Error) {
		return error.message;
	}
	if (typeof error === 'string') {
		return error;
	}
	return 'unhandled error';
}

/**
 * Node must write to stderr only: stdout is the message channel.
 */
function log(level: 'info' | 'warn' | 'error', message: string): void {
	process.stderr.write(`[host] ${level}: ${message}\n`);
}

function writeMessage(message: unknown): Promise<void> {
	const frame = encodeFrame(message);
	return new Promise((resolve, reject) => {
		process.stdout.write(frame, (error) => (error == null ? resolve() : reject(error)));
	});
}

export class NativeMessagingHost<
	Requests extends { [Name in keyof Requests]: RequestShape },
	Events extends { [Name in keyof Events]: EventShape },
> {
	readonly #handlers = new Map<string, (payload: unknown) => unknown>();

	on<Name extends keyof Requests & string>(
		event: Name,
		handler: RequestHandler<Requests[Name]['payload'], Requests[Name]['reply']>,
	): this {
		this.#handlers.set(event, (payload) => handler(payload as Requests[Name]['payload']));
		return this;
	}

	emit<Name extends keyof Events & string>(
		event: Name,
		payload: Events[Name]['payload'],
	): Promise<void> {
		// The envelope shape is checked by the type parameters at the call site.
		return writeMessage({ kind: 'event', event, payload });
	}

	async listen(stream: AsyncIterable<Buffer> = process.stdin): Promise<void> {
		let pending: Buffer = Buffer.alloc(0);
		for await (const chunk of stream) {
			pending = pending.length === 0 ? chunk : Buffer.concat([pending, chunk]);
			const { frames, rest } = takeFrames(pending);
			pending = rest;
			await Promise.all(frames.map((frame) => this.#dispatch(frame)));
		}
		if (pending.length > 0) {
			log('warn', `stream closed with ${pending.length} trailing bytes`);
		}
	}

	async #dispatch(frame: Buffer): Promise<void> {
		let decoded: unknown;
		try {
			decoded = JSON.parse(frame.toString('utf8'));
		} catch {
			await this.#fail('', '', 'invalid_json', 'frame body is not valid JSON');
			return;
		}
		if (!isNativeRequest(decoded)) {
			await this.#fail('', '', 'invalid_envelope', 'frame body is not a request envelope');
			return;
		}
		const handler = this.#handlers.get(decoded.event);
		if (handler == null) {
			await this.#fail(
				decoded.id,
				decoded.event,
				'unknown_event',
				`no handler is registered for "${decoded.event}"`,
			);
			return;
		}
		try {
			const reply = await handler(decoded.payload);
			await writeMessage({
				kind: 'response',
				id: decoded.id,
				event: decoded.event,
				ok: true,
				payload: reply ?? null,
			});
		} catch (error) {
			await this.#fail(decoded.id, decoded.event, 'handler_failed', describeError(error));
		}
	}

	async #fail(
		id: string,
		event: string,
		code: HostErrorCode,
		message: string,
	): Promise<void> {
		await writeMessage({ kind: 'response', id, event, ok: false, error: { code, message } });
	}
}
