/** Safari, and every browser on iPhone and iPad: they all run on WebKit. */
export const isWebKit = (ua = globalThis.navigator?.userAgent || '') => /AppleWebKit/.test(ua) && !/Chrome|Chromium|Android/.test(ua);
