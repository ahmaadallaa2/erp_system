export type Lang = "ar" | "en";
export type Vars = Record<string, string | number>;
export type TFn = (key: string, vars?: Vars) => string;
