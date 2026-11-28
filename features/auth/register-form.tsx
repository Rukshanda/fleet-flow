
"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

import { AuthCard } from "@/components/auth/auth-card";
import { AuthInput } from "@/components/auth/auth-input";
import { AuthTextarea } from "@/components/auth/auth-textarea";
import { AuthButton } from "@/components/auth/auth-button";
import { AuthAlert } from "@/components/auth/auth-alert";
import { RoleSelector } from "@/components/auth/role-selector";

type UserRole = "shipper" | "broker";

export function RegisterForm() {
  const router = useRouter();

  const [step, setStep] = useState<1 | 2>(1);
  const [role, setRole] = useState<UserRole>("shipper");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [account, setAccount] = useState({
    name: "",
    email: "",
    password: "",
  });

  const [company, setCompany] = useState({
    companyName: "",
    phone: "",
    website: "",
    address: "",
  });

  async function createAccount(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/auth/sign-up/email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify(account),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to create account.");
      }

      setStep(2);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
    } finally {
      setLoading(false);
    }
  }

  async function completeRegistration(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        "/api/account/complete-registration",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({
            role,
            ...company,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || "Unable to complete registration."
        );
      }

      router.push("/login?registered=true");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <AuthCard>
        <div className="mb-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#f47c38]">
            Step {step} of 2
          </p>

          <h1 className="mt-2 text-2xl font-bold text-[#073b3a]">
            {step === 1
              ? "Create your account"
              : "Tell us about your company"}
          </h1>

          <p className="mt-2 text-sm text-gray-500">
            {step === 1
              ? "Choose how you want to use FleetFlow."
              : "A few details to set up your company profile."}
          </p>
        </div>

        {error && <AuthAlert>{error}</AuthAlert>}

        {step === 1 ? (
          <form onSubmit={createAccount} className="space-y-5">
            <RoleSelector value={role} onChange={setRole} />

            <AuthInput
              id="name"
              label="Full name"
              type="text"
              required
              minLength={1}
              autoComplete="name"
              value={account.name}
              onChange={(e) =>
                setAccount({ ...account, name: e.target.value })
              }
              placeholder="Your full name"
            />

            <AuthInput
              id="email"
              label="Email address"
              type="email"
              required
              autoComplete="email"
              value={account.email}
              onChange={(e) =>
                setAccount({ ...account, email: e.target.value })
              }
              placeholder="you@company.com"
            />

            <AuthInput
              id="password"
              label="Password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={account.password}
              onChange={(e) =>
                setAccount({ ...account, password: e.target.value })
              }
              placeholder="At least 8 characters"
            />

            <AuthButton
              type="submit"
              variant="orange"
              loading={loading}
              loadingText="Creating account..."
            >
              Continue
            </AuthButton>

            <p className="text-center text-sm text-gray-500">
              Already have an account?{" "}
              <Link
                href="/login"
                className="font-semibold text-[#f47c38]"
              >
                Sign in
              </Link>
            </p>
          </form>
        ) : (
          <form
            onSubmit={completeRegistration}
            className="space-y-5"
          >
            <AuthInput
              id="companyName"
              label="Company name"
              type="text"
              required
              minLength={2}
              value={company.companyName}
              onChange={(e) =>
                setCompany({
                  ...company,
                  companyName: e.target.value,
                })
              }
              placeholder="Your company name"
            />

            <AuthInput
              id="phone"
              label="Phone number"
              type="tel"
              value={company.phone}
              onChange={(e) =>
                setCompany({
                  ...company,
                  phone: e.target.value,
                })
              }
              placeholder="+1 234 567 890"
            />

            <AuthInput
              id="website"
              label="Company website (optional)"
              type="url"
              value={company.website}
              onChange={(e) =>
                setCompany({
                  ...company,
                  website: e.target.value,
                })
              }
              placeholder="https://example.com"
            />

            <AuthTextarea
              id="address"
              label="Company address"
              value={company.address}
              onChange={(e) =>
                setCompany({
                  ...company,
                  address: e.target.value,
                })
              }
              placeholder="Company address"
              rows={3}
            />

            <AuthButton
              type="submit"
              variant="orange"
              loading={loading}
              loadingText="Completing registration..."
            >
              Complete registration
            </AuthButton>
          </form>
        )}
      </AuthCard>

      <p className="mt-6 text-center text-xs text-gray-400">
        By registering, you agree to FleetFlow&apos;s Terms and Privacy Policy.
      </p>
    </>
  );
}
