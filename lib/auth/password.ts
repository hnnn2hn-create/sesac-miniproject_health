// PRD 6.5 ACC-1: 비밀번호 10자 이상. Supabase Auth(minimum_password_length)와 같은 값을 앱에서도 먼저 검사한다.
export const MIN_PASSWORD_LENGTH = 10;

export type PasswordCheck = { ok: true } | { ok: false; code: "passwordTooShort" | "passwordMismatch" };

export function checkPassword(password: string, confirm?: string): PasswordCheck {
  if ([...password].length < MIN_PASSWORD_LENGTH) return { ok: false, code: "passwordTooShort" };
  if (confirm !== undefined && confirm !== password) return { ok: false, code: "passwordMismatch" };
  return { ok: true };
}

export function readCredentials(formData: FormData): { email: string; password: string } | null {
  const email = formData.get("email");
  const password = formData.get("password");
  if (typeof email !== "string" || typeof password !== "string") return null;
  const trimmed = email.trim();
  if (!trimmed.includes("@") || password.length === 0) return null;
  return { email: trimmed, password };
}
