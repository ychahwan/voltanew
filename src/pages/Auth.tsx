import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import logo from "@/assets/logo.svg";
import { useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  ArrowRight,
  KeyRound,
  Loader2,
  Lock,
  Phone,
  ShieldCheck,
} from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { friendlyAuthError } from "@/lib/auth-error";
import { useLanguage } from "@/lib/i18n";

interface AuthProps {
  redirectAfterAuth?: string;
}

function resolveRedirectAfterAuth(returnTo: string | null, fallback = "/app") {
  if (returnTo?.startsWith("/") && !returnTo.startsWith("//")) {
    return returnTo;
  }
  return fallback;
}

type Step = "signIn" | "changePassword";

function Auth({ redirectAfterAuth }: AuthProps = {}) {
  const { isLoading: authLoading, isAuthenticated, user, signIn, signOut } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirect = resolveRedirectAfterAuth(
    searchParams.get("returnTo"),
    redirectAfterAuth,
  );

  const changePassword = useAction(api.users.changeMyPassword);

  // Step is derived from auth state + URL param — no stale-closure races.
  const step: Step =
    isAuthenticated && (user?.mustChangePassword || searchParams.get("changePassword") === "1")
      ? "changePassword"
      : "signIn";
  const setStep = (_s: Step) => {
    // Compatibility no-op: step transitions are state-driven now.
    // Clearing the changePassword param keeps the UI in sync.
  };
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Temp-password flow: after signing in with a temp password, force a change.
  // Signed-in users without the temp-password flag go straight to the app.
  useEffect(() => {
    if (!authLoading && isAuthenticated && !user?.mustChangePassword && step === "signIn") {
      navigate(redirect);
    }
  }, [authLoading, isAuthenticated, user, step, navigate, redirect]);

  const handleSignIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsLoading(true);
    setError(null);
    try {
      await signIn("phonepassword", {
        flow: "signIn",
        phone,
        password,
      });
      // After sign-in, state updates drive the flow: if mustChangePassword,
      // RequireAuth redirects to /auth?changePassword=1 and the step switches.
    } catch (err) {
      setError(
        friendlyAuthError(err, t("Sign-in failed. Please try again.")),
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleChangePassword = async () => {
    if (newPassword !== confirmPassword) {
      setError(t("New passwords do not match"));
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      await changePassword({
        currentPassword,
        newPassword,
      });
      toast.success(t("Password updated"));
      // Force fresh user state, then enter the app.
      navigate(redirect, { replace: true });
      navigate(0);
    } catch (err) {
      setError(friendlyAuthError(err, t("Failed to change password")));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen hero-glow grid-backdrop flex flex-col">
      <div className="flex-1 flex items-center justify-center p-4">
        <Card className="min-w-[350px] max-w-sm shadow-lg border-border/70">
          {step === "signIn" ? (
            <>
              <CardHeader className="text-center">
                <div className="flex justify-center">
                  <img
                    src={logo}
                    alt="Logo"
                    width={56}
                    height={56}
                    className="rounded-xl mb-3 mt-2 cursor-pointer"
                    onClick={() => navigate("/")}
                  />
                </div>
                <CardTitle className="text-xl">{t("Sign in to Volta")}</CardTitle>
                <CardDescription>{t("Use your phone number and password")}</CardDescription>
              </CardHeader>
              <form onSubmit={handleSignIn}>
                <CardContent className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="phone">{t("Phone number")}</Label>
                    <div className="relative">
                      <Phone className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
                      <Input
                        id="phone"
                        type="tel"
                        placeholder="+961 3 123 456"
                        className="pl-9"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        disabled={isLoading}
                        required
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="password">{t("Password")}</Label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
                      <Input
                        id="password"
                        type="password"
                        placeholder="••••••••"
                        className="pl-9"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        disabled={isLoading}
                        required
                      />
                    </div>
                  </div>
                  {error && <p className="text-sm text-destructive">{error}</p>}
                </CardContent>
                <CardFooter className="flex-col gap-3 pb-6">
                  <Button type="submit" className="w-full" disabled={isLoading || !phone || !password}>
                    {isLoading ? (
                      <>
                        <Loader2 className="mr-2 size-4 animate-spin" /> {t("Signing in…")}
                      </>
                    ) : (
                      <>
                        {t("Sign in")} <ArrowRight className="ml-2 size-4" />
                      </>
                    )}
                  </Button>
                  <p className="text-xs text-muted-foreground text-center">
                    Your account is created by your utility's admin. Ask them if
                    you don't have credentials yet.
                  </p>
                </CardFooter>
              </form>
            </>
          ) : (
            <>
              <CardHeader className="text-center">
                <div className="mx-auto mt-2 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <KeyRound className="size-6" />
                </div>
                <CardTitle className="mt-3 text-xl">{t("Set a new password")}</CardTitle>
                <CardDescription>
                  {t("You signed in with a temporary password. Choose a new one to continue.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="current-password">{t("Current (temporary) password")}</Label>
                  <Input
                    id="current-password"
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="new-password">{t("New password")}</Label>
                  <Input
                    id="new-password"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder={t("At least 8 characters")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="confirm-password">{t("Confirm new password")}</Label>
                  <Input
                    id="confirm-password"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </div>
                {error && <p className="text-sm text-destructive">{error}</p>}
              </CardContent>
              <CardFooter className="flex-col gap-3 pb-6">
                <Button
                  className="w-full"
                  disabled={
                    isLoading ||
                    !currentPassword ||
                    newPassword.length < 8 ||
                    newPassword !== confirmPassword
                  }
                  onClick={handleChangePassword}
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="mr-2 size-4 animate-spin" /> {t("Saving…")}
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="mr-2 size-4" /> {t("Save & continue")}
                    </>
                  )}
                </Button>
                <Button
                  variant="ghost"
                  className="w-full"
                  onClick={async () => {
                    await signOut();
                    window.location.href = "/auth";
                  }}
                >
                  {t("Cancel and sign out")}
                </Button>
              </CardFooter>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function AuthPage(props: AuthProps) {
  return (
    <Suspense>
      <Auth {...props} />
    </Suspense>
  );
}
