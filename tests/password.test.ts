import { describe, expect, it } from "vitest";
import { MIN_PASSWORD_LENGTH, checkPassword, readCredentials } from "@/lib/auth/password";
import { errorMessage } from "@/lib/copy/ko";

describe("비밀번호 규칙(PRD 6.5)", () => {
  it("ACC-1 최소 길이는 10자", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(10);
  });

  it("ACC-1 9자 비밀번호는 거부", () => {
    expect(checkPassword("abcdefghi")).toEqual({ ok: false, code: "passwordTooShort" });
  });

  it("ACC-1 10자 비밀번호는 허용", () => {
    expect(checkPassword("abcdefghij")).toEqual({ ok: true });
  });

  it("ACC-1 한글도 글자 수로 센다", () => {
    expect(checkPassword("가나다라마바사아자차").ok).toBe(true);
    expect(checkPassword("가나다라마바사아자").ok).toBe(false);
  });

  it("비밀번호 변경 시 확인 값이 다르면 거부", () => {
    expect(checkPassword("abcdefghij", "abcdefghik")).toEqual({ ok: false, code: "passwordMismatch" });
  });

  it("오류 코드는 정해진 문구로만 바뀌고 모르는 코드는 무시", () => {
    expect(errorMessage("passwordTooShort")).toContain("10자");
    expect(errorMessage("toString")).toBeNull();
    expect(errorMessage("<script>")).toBeNull();
  });
});

describe("로그인 입력 읽기", () => {
  it("이메일 앞뒤 공백을 지우고 읽는다", () => {
    const form = new FormData();
    form.set("email", "  a@example.com ");
    form.set("password", "abcdefghij");
    expect(readCredentials(form)).toEqual({ email: "a@example.com", password: "abcdefghij" });
  });

  it("이메일 형식이 아니거나 비밀번호가 없으면 null", () => {
    const form = new FormData();
    form.set("email", "not-an-email");
    form.set("password", "x");
    expect(readCredentials(form)).toBeNull();
    const empty = new FormData();
    expect(readCredentials(empty)).toBeNull();
  });
});
