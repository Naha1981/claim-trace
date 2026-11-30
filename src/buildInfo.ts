declare const __BUILD_COMMIT__: string | undefined;
/** Short commit this build was made from, or 'dev' when unknown. */
export const BUILD_COMMIT: string = typeof __BUILD_COMMIT__ === 'string' ? __BUILD_COMMIT__ : 'dev';
