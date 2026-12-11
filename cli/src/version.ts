declare const __WEIR_VERSION__: string;

/** Injected by build.mjs from package.json. */
export const VERSION: string =
  typeof __WEIR_VERSION__ === "string" ? __WEIR_VERSION__ : "0.0.0-dev";
