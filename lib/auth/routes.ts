export const GUIDE_PATH = "/guide";
export const START_PATH = "/start";
export const LOGIN_PATH = "/login";
export const HOME_PATH = "/home";
export const SETTINGS_PATH = "/settings";
export const CONSENT_PATH = "/consent";

// 로그인해야 들어갈 수 있는 경로. 새 보호 화면은 여기에 접두사를 더한다.
const PROTECTED_PREFIXES = [
  HOME_PATH,
  SETTINGS_PATH,
  CONSENT_PATH,
  "/documents",
  "/timeline",
  "/card",
  "/meds",
  "/symptoms",
  "/self-reports",
  "/family",
  // 초대 수락(SCR-18)은 계정이 있어야 한다(get/accept_invitation은 authenticated만)
  "/invite",
  "/notifications",
] as const;

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix));
}

export function isLoginPath(pathname: string): boolean {
  return matchesPrefix(pathname, LOGIN_PATH) || matchesPrefix(pathname, START_PATH);
}
