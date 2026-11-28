
import { AuthShell } from "@/components/auth/auth-shell";
import { RegisterForm } from "@/features/auth/register-form";

export default function RegisterPage() {
  return (
    <AuthShell width="xl">
      <RegisterForm />
    </AuthShell>
  );
}
