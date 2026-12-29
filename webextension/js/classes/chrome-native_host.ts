#!/usr/bin/env node
import utils from "node:timers/promises";
import {NativeMessagingHost} from "./native/host.js";
import type {ExtensionToNative, NativeToExtension} from "./chrome-native_protocol.js";

const startedAt = new Date().toISOString();

/**
 * Node must write to stderr only: stdout is the message channel.
 */
function log(level: 'info' | 'warn' | 'error', message: string): void {
	process.stderr.write(`[host] ${level}: ${message}\n`);
}


const host = new NativeMessagingHost<ExtensionToNative, NativeToExtension>();

host.on('echo', ({ text }) => {
	log('info', text);
	return { text };
});

host.on('sleep', async ({ delay }) => {
	const start = Date.now();
	await utils.scheduler.wait(delay);
	return { elapsed: (Date.now() - start) };
});

// Chrome closes the pipe when the extension disconnects; the next write fails
// with EPIPE and that is a clean shutdown, not a crash.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
	if (error.code === 'EPIPE') {
		process.exit(0);
	}
	throw error;
});

await host.emit('host.ready', { pid: process.pid, startedAt });
await host.listen();
