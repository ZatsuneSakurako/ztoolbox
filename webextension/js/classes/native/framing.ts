const HEADER_SIZE = 4;

/**
 * Chrome caps host-to-browser messages at 1 MiB and Firefox caps both
 * directions at 1 MiB. We use that as the hard limit in both directions so a
 * hostile or buggy peer cannot make the host buffer unbounded data.
 */
export const MAX_FRAME_BYTES = 1024 * 1024;

export class FrameError extends Error {
	readonly code: string;

	constructor(code: string, message: string) {
		super(message);
		this.name = 'FrameError';
		this.code = code;
	}
}

export function encodeFrame(message: unknown): Buffer {
	const body = Buffer.from(JSON.stringify(message), 'utf8');
	if (body.byteLength > MAX_FRAME_BYTES) {
		throw new FrameError(
			'frame_too_large',
			`message is ${body.byteLength} bytes, limit is ${MAX_FRAME_BYTES}`,
		);
	}
	const frame = Buffer.allocUnsafe(HEADER_SIZE + body.byteLength);
	frame.writeUInt32LE(body.byteLength, 0);
	body.copy(frame, HEADER_SIZE);
	return frame;
}

function peekFrame(pending: Buffer): Buffer | null {
	if (pending.length < HEADER_SIZE) {
		return null;
	}
	const length = pending.readUInt32LE(0);
	if (length > MAX_FRAME_BYTES) {
		throw new FrameError(
			'frame_too_large',
			`frame announces ${length} bytes, limit is ${MAX_FRAME_BYTES}`,
		);
	}
	const end = HEADER_SIZE + length;
	if (pending.length < end) {
		return null;
	}
	return pending.subarray(HEADER_SIZE, end);
}

export function takeFrames(pending: Buffer): { frames: Buffer[]; rest: Buffer } {
	const frame = peekFrame(pending);
	if (frame == null) {
		return { frames: [], rest: pending };
	}
	const { frames, rest } = takeFrames(pending.subarray(HEADER_SIZE + frame.length));
	return { frames: [frame, ...frames], rest };
}
