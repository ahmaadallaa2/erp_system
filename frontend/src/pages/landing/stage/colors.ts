import { Vector3 } from "three";

/** The scene writes display colours itself, so these are plain sRGB. The same values are in shared/css/tokens.css. */
const rgb = (hex: number) => new Vector3((hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);

export const NIGHT = rgb(0x050c18);
export const INK = rgb(0x0b1829); // --color-ink of the ERP
export const DEEP = rgb(0x132a49);
export const EMBER = rgb(0x6e4413);
export const GOLD = rgb(0xe9bc6e); // --color-brand-gold: the diamond of the mark
export const LIGHT = rgb(0xffd38a);
export const HOT = rgb(0xfff4db);
