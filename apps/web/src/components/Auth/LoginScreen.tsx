import { AppLogo } from "@components/AppLogo.tsx";
import { Button } from "@components/UI/Button.tsx";
import {
  ACCESS_ROLE_OPTIONS,
  type AccessRole,
  loginWithCredentials,
} from "@core/auth/accessStore.ts";
import { LogInIcon } from "lucide-react";
import { type FormEvent, useState } from "react";

export const LoginScreen = () => {
  const [role, setRole] = useState<AccessRole>("admin");
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const result = loginWithCredentials(role, loginId, password);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
  };

  return (
    <div className="flex min-h-dvh w-full items-center justify-center bg-app p-4 text-primary">
      <form
        onSubmit={handleSubmit}
        className="flex w-full max-w-[380px] flex-col gap-5 rounded-panel border border-control bg-surface p-6 shadow-dialog"
      >
        <div className="flex flex-col items-center gap-2 text-center">
          <AppLogo className="size-14 object-contain" />
          <h1 className="m-0 text-header-lg font-semibold text-primary">
            STAN Desktop
          </h1>
          <p className="m-0 text-help text-muted">
            Select access level and sign in to continue.
          </p>
        </div>

        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="access-level-select"
              className="text-xs font-semibold tracking-wide text-secondary uppercase"
            >
              Access Level
            </label>
            <select
              id="access-level-select"
              value={role}
              onChange={(event) => {
                setRole(event.target.value as AccessRole);
                if (error) setError("");
              }}
              className="h-10 w-full cursor-pointer rounded-control border border-input bg-app px-3 text-sm text-primary focus:border-accent focus:outline-none"
            >
              {ACCESS_ROLE_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="login-id-input"
              className="text-xs font-semibold tracking-wide text-secondary uppercase"
            >
              Login ID
            </label>
            <input
              id="login-id-input"
              type="text"
              autoComplete="username"
              value={loginId}
              onChange={(event) => {
                setLoginId(event.target.value);
                if (error) setError("");
              }}
              placeholder="Enter login ID"
              className="h-10 w-full rounded-control border border-input bg-app px-3 text-sm text-primary placeholder:text-muted focus:border-accent focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="login-password-input"
              className="text-xs font-semibold tracking-wide text-secondary uppercase"
            >
              Password
            </label>
            <input
              id="login-password-input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (error) setError("");
              }}
              placeholder="Enter password"
              className="h-10 w-full rounded-control border border-input bg-app px-3 text-sm text-primary placeholder:text-muted focus:border-accent focus:outline-none"
            />
          </div>

          {error ? (
            <p role="alert" className="m-0 text-xs font-medium text-danger">
              {error}
            </p>
          ) : null}
        </div>

        <Button
          type="submit"
          variant="primary"
          className="w-full"
          icon={<LogInIcon className="size-4" aria-hidden="true" />}
        >
          Login
        </Button>
      </form>
    </div>
  );
};
