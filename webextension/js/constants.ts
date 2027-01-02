export const webRequestFilter: chrome.webRequest.RequestFilter = { urls: ['<all_urls>'], types: ['main_frame'] };

export const _userStylesStoreKey = '_userStyles',
	_tabStylesStoreKey = '_tabUserStyles',
	_userStylesStateStoreKey = '_userStylesState',
	_userScriptsStoreKey = '_userScripts',
	_userScriptsStateStoreKey = '_userScriptsState'
;
