// 웹 푸시 구독 주소 허용 목록(보안 검토 S4-5). 브라우저 푸시 서비스 주소만 받는다.
// DB 검사(20261228120000_security_fixes.sql push_subscriptions_endpoint_allowed)와 같은 식이다.
// 호스트 바로 뒤에 '/'가 와야 해서 포트·사용자 정보(@)·다른 호스트로 새는 주소는 맞지 않는다.

export const PUSH_ENDPOINT_MAX_LENGTH = 2048;
/** 한 사용자가 가질 수 있는 구독 수(DB 트리거와 같다). */
export const MAX_PUSH_SUBSCRIPTIONS = 5;

const ALLOWED_PUSH_ENDPOINT =
  /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)\//;

export function isAllowedPushEndpoint(endpoint: string): boolean {
  return endpoint.length <= PUSH_ENDPOINT_MAX_LENGTH && ALLOWED_PUSH_ENDPOINT.test(endpoint);
}
