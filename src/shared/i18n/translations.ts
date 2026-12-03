export { EN } from "./en";
export { ZH } from "./zh";

export type TranslationKey = keyof typeof import("./en").EN;
