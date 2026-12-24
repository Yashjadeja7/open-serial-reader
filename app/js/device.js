// "This phone", "this tablet" or "this computer": what the reader calls the thing in front of them.

export function deviceName(ua = '', { mobile, touchMac = false } = {}) {
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || (/Macintosh/.test(ua) && touchMac)) return 'tablet';
  if (mobile === true || /iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua)) return 'phone';
  return 'computer';
}

export function thisDevice() {
  const n = typeof navigator === 'undefined' ? {} : navigator;
  return `this ${deviceName(n.userAgent, { mobile: n.userAgentData && n.userAgentData.mobile, touchMac: n.maxTouchPoints > 1 })}`;
}
