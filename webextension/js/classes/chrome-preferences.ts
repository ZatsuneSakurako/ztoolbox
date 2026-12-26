export async function getPreferences(...prefIds: string[]): Promise<Map<any, any>> {
	const output = new Map();
	try {
		const response = await chrome.runtime.sendMessage({
			id: 'getPreferences',
			data: {
				preferences: prefIds,
			},
		});
		if (response && typeof response === 'object' && 'preferences' in response) {
			for (const [id, value] of Object.entries(response.preferences)) {
				output.set(id, value);
			}
		} else {
			// noinspection ExceptionCaughtLocallyJS
			throw new Error('UNEXPECTED_RESPONSE', response);
		}
	} catch (e) {
		console.error(e);
	}
	return output;
}
