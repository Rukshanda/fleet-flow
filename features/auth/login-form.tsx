
"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { AuthCard } from "@/components/auth/auth-card";
import { AuthInput } from "@/components/auth/auth-input";
import { AuthButton } from "@/components/auth/auth-button";
import { AuthAlert } from "@/components/auth/auth-alert";

const dashboardPaths: Record<string, string> = {
  owner: "/dashboard",
  dispatcher: "/dispatcher",
  driver: "/driver",
  shipper: "/shipper/dashboard",
  broker: "/broker/dashboard",
};

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const registered = searchParams.get("registered") === "true";
 
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
 
 
  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    setError("");
    setLoading(true);

    try {
      const signInResponse = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          email: email.trim(),
          password,
        }),
      });

      const signInData = await signInResponse.json();

      if (!signInResponse.ok) {
        throw new Error(
          signInData.message ||
            signInData.error?.message ||
            "Invalid email or password."
        );
      }

      const sessionResponse = await fetch("/api/auth/get-session", {
        credentials: "include",
        cache: "no-store",
      });

      if (!sessionResponse.ok) {
        throw new Error("Unable to retrieve your account session.");
      }

      const sessionData = await sessionResponse.json();

      if (!sessionData?.user) {
        throw new Error("Your session could not be verified.");
      }

      const destination = dashboardPaths[sessionData.user.role];

      if (!destination) {
        throw new Error("Your account has an unrecognized role.");
      }

      router.replace(destination);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <div className="mb-6 text-center">
        <h1 className="text-2xl font-bold text-gray-900">
          Welcome back
        </h1>

        <p className="mt-2 text-sm text-gray-600">
          Sign in to access your FleetFlow account.
        </p>
      </div>

      <AuthCard>
        {registered && (
          <AuthAlert variant="success">
            Your account has been created successfully. Please sign in.
          </AuthAlert>
        )}

        {error && <AuthAlert>{error}</AuthAlert>}

        <form onSubmit={handleSubmit} className="space-y-5">
          <AuthInput
            id="email"
            label="Email address"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
          />

          <AuthInput
            id="password"
            label="Password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
          />

          <div className="flex justify-end">
            <Link
              href="/forgot-password"
              className="text-sm font-medium text-[#0b625e] transition-colors hover:text-[#f47c38]"
            >
              Forgot password?
            </Link>
          </div>

          <AuthButton
            type="submit"
            loading={loading}
            loadingText="Signing in..."
          >
            Sign in
          </AuthButton>
        </form>

        <div className="mt-6 border-t border-gray-200 pt-6 text-center">
          <p className="text-sm text-gray-600">
            Don&apos;t have an account?{" "}
            <Link
              href="/register"
              className="font-semibold text-[#0b625e] hover:text-[#f47c38]"
            >
              Create an account
            </Link>
          </p>
        </div>
      </AuthCard>

      <p className="mt-6 text-center text-xs text-gray-500">
        Secure access to your freight operations.
      </p>
    </>
  );
}
