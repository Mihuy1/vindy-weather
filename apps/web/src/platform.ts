interface NavigatorUAData {
  platform?: string;
}

const APPLE_PLATFORM = /mac|iphone|ipad|ipod/i;

export function isApplePlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  const userAgentData = (navigator as Navigator & { userAgentData?: NavigatorUAData }).userAgentData;
  return APPLE_PLATFORM.test(userAgentData?.platform || navigator.platform || "");
}
