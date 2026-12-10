"use client";

import { useActionState } from "react";
import { loginAction, type LoginState } from "../actions";

export function LoginForm({ slug }: { slug: string }) {
  const [state, formAction, pending] = useActionState<LoginState, FormData>(
    loginAction.bind(null, slug),
    {},
  );

  return (
    <form action={formAction} className="mt-8 space-y-4">
      <label className="block">
        <span className="text-sm font-bold text-stone-700">كلمة السر</span>
        <input
          name="password"
          type="password"
          required
          autoFocus
          autoComplete="current-password"
          className="mt-1.5 block w-full rounded-xl border-0 bg-white px-4 py-3 text-lg ring-1 ring-stone-300 focus:ring-2 focus:ring-accent focus:outline-none"
          aria-invalid={Boolean(state.error)}
          aria-describedby={state.error ? "login-error" : undefined}
        />
      </label>
      {state.error && (
        <p id="login-error" role="alert" className="text-sm font-bold text-red-600">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-xl bg-accent px-4 py-3 text-lg font-black text-white disabled:opacity-60"
      >
        {pending ? "جارٍ الدخول…" : "دخول"}
      </button>
    </form>
  );
}
