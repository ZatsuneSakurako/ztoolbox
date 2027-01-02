let panelPorts = new Set<chrome.runtime.Port>();
export function getPanelPorts() {
	return panelPorts;
}

function onDisconnect(port:chrome.runtime.Port) {
	panelPorts.delete(port);
	port.onDisconnect.removeListener(onDisconnect);
}

chrome.runtime.onConnect.addListener(port => {
	if (port.name !== 'panel' || !port.sender || port.sender.id !== chrome.runtime.id) {
		port.disconnect();
		return;
	}

	panelPorts.add(port);
	port.onDisconnect.addListener(onDisconnect);
});
