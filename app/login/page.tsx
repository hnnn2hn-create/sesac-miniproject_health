import { FormMessage } from "@/app/form-message";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password";
import { errorMessage, ko } from "@/lib/copy/ko";
import { signIn, signUp } from "./actions";

const inputClass = "rounded-md border border-slate-300 px-3 py-2 text-base";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const t = ko.login;

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-6">
      <h1 className="text-2xl font-bold">
        {ko.appName} {t.title}
      </h1>
      <FormMessage error={errorMessage(error)} />
      <form className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm">
          {t.email}
          <input name="email" type="email" autoComplete="email" required className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t.password}
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            className={inputClass}
          />
          <span className="text-sm text-slate-500">{t.passwordHint}</span>
        </label>
        <button formAction={signIn} className="rounded-md bg-teal-700 px-4 py-2 font-semibold text-white">
          {t.submit}
        </button>
        <button formAction={signUp} className="rounded-md border border-teal-700 px-4 py-2 font-semibold text-teal-800">
          {t.signUp}
        </button>
      </form>
      <p className="text-sm text-slate-600">{t.signUpHint}</p>
      <p className="text-sm text-slate-600">{t.forgotPassword}</p>
    </main>
  );
}
