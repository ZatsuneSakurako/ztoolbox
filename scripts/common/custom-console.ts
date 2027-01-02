import {styleText} from "node:util";

export function error(msg:string) {
	return console.log(styleText(['bold', 'red'], msg));
}

export function warning(msg:string) {
	return console.log(styleText('yellow', msg));
}

export function info(msg:string) {
	return console.log(styleText('blueBright', msg));
}

export function success(msg:string) {
	return console.log(styleText('green', msg));
}
