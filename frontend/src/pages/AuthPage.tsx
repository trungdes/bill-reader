import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { ApiError } from "../api.ts";
import { useAuth } from "../auth/context.ts";

type Mode = "login" | "register";

const copy = {
  login: {
    title: "Sign in",
    submit: "Sign in",
    switchText: "New to Bill Reader?",
    switchLink: "Create an account",
    switchTo: "/register",
  },
  register: {
    title: "Create your account",
    submit: "Create account",
    switchText: "Already have an account?",
    switchLink: "Sign in",
    switchTo: "/login",
  },
};

export function AuthPage({ mode }: { mode: Mode }) {
  const { user, login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [submitting, setSubmitting] = useState(false);
  const text = copy[mode];

  // Where to go after signing in: the page that sent the user here, or the bill list.
  const from = (location.state as { from?: string } | null)?.from ?? "/bills";
  if (user) {
    return <Navigate to={from} replace />;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    try {
      await (mode === "login" ? login(email, password) : register(email, password));
      navigate(from, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        // Field errors are shown under each field; the general message only when there are none.
        const hasFieldErrors = Object.keys(err.fields).length > 0;
        setError(hasFieldErrors ? null : err.message);
        setFieldErrors(err.fields);
      } else {
        setError("Could not reach the server. Check that the backend is running.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto mt-[12vh] w-full max-w-sm px-6">
      <p className="text-lg font-bold tracking-tight">Bill Reader</p>
      <h1 className="mt-8 text-3xl font-semibold tracking-tight">{text.title}</h1>

      <form onSubmit={handleSubmit} className="mt-8 space-y-5" noValidate>
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={setEmail}
          errors={fieldErrors.email}
        />
        <Field
          label="Password"
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          hint={mode === "register" ? "At least 8 characters." : undefined}
          value={password}
          onChange={setPassword}
          errors={fieldErrors.password}
        />

        {error && (
          <p role="alert" className="text-sm text-error">
            {error}
          </p>
        )}

        <button type="submit" disabled={submitting} className="btn-primary w-full">
          {submitting ? "Please wait…" : text.submit}
        </button>
      </form>

      <p className="mt-6 text-sm text-muted">
        {text.switchText}{" "}
        <Link to={text.switchTo} state={location.state} className="link">
          {text.switchLink}
        </Link>
      </p>
    </main>
  );
}

type FieldProps = {
  label: string;
  type: string;
  autoComplete: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  errors?: string[];
};

function Field({ label, type, autoComplete, value, onChange, hint, errors }: FieldProps) {
  const id = `field-${label.toLowerCase()}`;
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        type={type}
        autoComplete={autoComplete}
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={errors ? true : undefined}
        aria-describedby={hint || errors ? `${id}-note` : undefined}
        className="input mt-1.5"
      />
      {(errors || hint) && (
        <p id={`${id}-note`} className={`mt-1.5 text-sm ${errors ? "text-error" : "text-muted"}`}>
          {errors ? errors.join(" ") : hint}
        </p>
      )}
    </div>
  );
}
