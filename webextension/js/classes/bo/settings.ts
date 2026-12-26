export type PrimitivesValues = string | number | boolean | null;
export interface JsonObject {
	[key: string]: RandomJsonData;
}
export type RandomJsonData = PrimitivesValues | JsonObject | RandomJsonData[];
