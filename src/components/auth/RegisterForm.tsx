"use client";

import { useState } from "react";
import {
  Eye,
  EyeOff,
  ArrowLeft,
  Loader2,
  Check,
  Camera,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import { LogoMark } from "@/components/brand/Logo";
import { AccountTypeToggle } from "./AccountTypeToggle";
import { PhoneInput } from "./PhoneInput";
import { SecureFooter } from "./SecureFooter";
import { LegalDocsDialog } from "@/components/common/LegalDocsDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { useAuth, toApiType, type UiAccountType } from "@/hooks/useAuth";
import { useRouterStore } from "@/store/routerStore";
import { useAuthStore } from "@/store/authStore";
import { ApiClientError } from "@/lib/api/client";
import {
  isValidSaudiPhone,
  isValidEmail,
  normalizeSaudiPhone,
  normalizeDigits,
} from "@/lib/format";
import { authApi, isDemoMode, normalizeUserProfile } from "@/lib/api/services";
import {
  setProfileIncompleteFlag,
} from "@/lib/profileCompletion";
import { useTranslation } from "@/i18n";
import type { AuthSession } from "@/types/api";

type RegisterStep = "phone" | "otp" | "profile";

/**
 * Register form — 3-step in-place card flow (no page movement):
 *   1. phone  — account type + Saudi phone + terms agreement → request OTP
 *   2. otp    — verify OTP code → hold session, move to profile step
 *   3. profile — avatar + merchant fields + name/email/password → complete
 *               OR "skip now" → enter restricted browsing mode
 *
 * The auth session is committed to the store only at the end of step 3,
 * so the AppRouter does not redirect away mid-flow.
 */
export function RegisterForm() {
  const { requestOtp } = useAuth();
  const navigate = useRouterStore((s) => s.navigate);
  const setAuthUser = useAuthStore((s) => s.setUser);
  const setAuthSession = useAuthStore((s) => s.setSession);
  const { t } = useTranslation();

  const [step, setStep] = useState<RegisterStep>("phone");

  // Shared account fields
  const [accountType, setAccountType] = useState<UiAccountType>("merchant");
  const [phone, setPhone] = useState("");
  const [agree, setAgree] = useState(false);
  // Legal docs dialogs (terms / privacy) opened from the agreement checkbox.
  const [termsOpen, setTermsOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  // OTP
  const [code, setCode] = useState("");
  // Held session from OTP verification — committed only at profile completion.
  const [heldSession, setHeldSession] = useState<AuthSession | null>(null);

  // Profile fields (step 3) — lightweight & unified for both customer and
  // merchant. Store name + commercial register + national id are now collected
  // later from inside the Profile page (per the new UX spec), NOT during the
  // initial registration card, so the signup flow stays fast and the merchant
  // can finish onboarding at their own pace.
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass, setShowPass] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fullPhone = normalizeSaudiPhone(phone);

  // --- Per-step validation ---
  const phoneStepValid = isValidSaudiPhone(phone) && agree;
  // The backend requires a 6-digit OTP ("OTP must be 6 digits"). The input
  // field is already capped at 6 chars — only the validation gate was loose
  // (>= 4), which let users submit a 4-digit code and hit a 400.
  const otpStepValid = normalizeDigits(code).replace(/\s/g, "").length === 6;
  // Backend (auth.dto.ts) requires ≥8 chars containing at least one letter and
  // one digit. We surface three live checks so the user can fix each one
  // before pressing save instead of guessing why the button "doesn't work".
  const passHasLength = password.length >= 8;
  const passHasLetter = /[A-Za-z]/.test(password);
  const passHasDigit = /\d/.test(password);
  const passwordStrong = passHasLength && passHasLetter && passHasDigit;

  // ===== Step 1: phone + terms → request OTP =====
  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidSaudiPhone(phone)) {
      setError(t("auth.errors.invalidSaudiPhone"));
      return;
    }
    if (!agree) {
      setError(t("auth.errors.mustAgreeTerms"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await requestOtp(fullPhone, accountType);
      setStep("otp");
      toast.success(t("auth.errors.otpSentToPhoneToast"));
    } catch (e2) {
      const msg = e2 instanceof ApiClientError ? e2.message : t("auth.errors.sendOtpFailed");
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  // ===== Step 2: verify OTP → hold session, move to profile =====
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = normalizeDigits(code).replace(/\s/g, "");
    if (cleanCode.length !== 6) {
      setError(t("auth.errors.pleaseEnterOtp"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const session = await authApi.verifyOtp(
        fullPhone,
        cleanCode,
        toApiType(accountType)
      );
      if (!session.accessToken) throw new Error("missing_access_token");
      // Hold the session locally — do NOT commit to the auth store yet,
      // otherwise the AppRouter would redirect away before the profile step.
      setHeldSession(session);
      setStep("profile");
      toast.success(t("auth.errors.otpVerifiedCompleteProfile"));
    } catch (e2) {
      const msg = e2 instanceof ApiClientError ? e2.message : t("auth.errors.invalidOtpCode");
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  // ===== Step 3a: complete profile → commit session → dashboard (restricted) =====
  //
  // Per the new UX spec, the registration card collects only the essentials:
  // avatar (optional), full name, email (optional), and a password. Store
  // name, commercial register, national id, and address are completed later
  // from the Profile page. So even after a successful save here the account
  // is still flagged incomplete (restricted browsing) until the user fills
  // those fields in their profile — the restriction modal will guide them.
  const handleCompleteProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const accessToken = heldSession?.accessToken;
    if (!accessToken) {
      setError(t("auth.errors.sessionExpiredReverify"));
      setStep("phone");
      return;
    }
    // Specific Arabic messages for each missing condition (no silent disable).
    if (fullName.trim().length < 2) {
      setError(t("auth.errors.nameMin2"));
      return;
    }
    if (email && !isValidEmail(email)) {
      setError(t("auth.errors.invalidEmail"));
      return;
    }
    if (!passHasLength) {
      setError(t("auth.errors.passwordNeed8"));
      return;
    }
    if (!passHasLetter) {
      setError(t("auth.errors.passwordNeedLetter"));
      return;
    }
    if (!passHasDigit) {
      setError(t("auth.errors.passwordNeedDigit"));
      return;
    }
    if (password !== confirmPassword) {
      setError(t("auth.errors.passwordMismatch"));
      return;
    }

    setBusy(true);
    setError(null);
    try {
      // 1. Persist name + email on the user record. authApi.updateMe returns
      //    a normalized, merged UserProfile (with store), so we can store it
      //    directly without losing any nested fields.
      let savedUser;
      let profileSaveFailed = false;
      try {
        savedUser = await authApi.updateMe(accessToken, {
          name: fullName.trim(),
          fullName: fullName.trim(),
          email: email.trim() || undefined,
        });
      } catch {
        profileSaveFailed = true;
      }

      // 2. Persist the password the user just chose.
      // The backend's OTP-verified registration flow does NOT save a password
      // automatically — without this call the user can never log in again
      // after logging out. We send only { newPassword } because the DTO marks
      // currentPassword as `.min(1).optional()`; for a freshly OTP-verified
      // account there is no current password to supply.
      let passwordSaveFailed = false;
      try {
        await authApi.changePassword(accessToken, { newPassword: password });
        try {
          window.localStorage.setItem("masarx-has-password", "1");
        } catch {
          // ignore storage errors
        }
      } catch {
        passwordSaveFailed = true;
      }

      // 3. Commit the authenticated session. Normalize the held session so
      //    the store holds a flat profile (store + nationalId + city merged)
      //    rather than the raw nested OTP envelope.
      const baseUser = normalizeUserProfile(heldSession);
      const finalUser = { ...baseUser, ...(savedUser ?? {}), name: fullName.trim(), fullName: fullName.trim(), email: email.trim() || baseUser.email, phone: fullPhone, accountType: toApiType(accountType) };
      setAuthUser(finalUser);
      setAuthSession({
        accessToken,
        refreshToken: heldSession.refreshToken,
        expiresAt: heldSession.expiresAt,
        accountType: toApiType(accountType),
        phone: fullPhone,
      });

      // 4. IMPORTANT: keep the restriction flag ON. The user has not yet
      //    provided national id + city + address (+ store/cr for merchants),
      //    so creating shipments must stay blocked until they finish those
      //    fields in the Profile page.
      setProfileIncompleteFlag(true);

      toast.success(t("auth.errors.accountCreatedSuccess"));
      if (profileSaveFailed) toast.warning(t("auth.errors.profileSaveWarning"));
      if (passwordSaveFailed) {
        // Critical: the account works now but the user won't be able to log
        // back in after logout. Surface it loudly, not as a generic warning.
        toast.error(t("auth.errors.passwordSaveFailed"));
      } else {
        toast.info(t("auth.errors.completeProfileReminder"));
      }
      navigate("dashboard");
    } catch (e2) {
      const msg = e2 instanceof ApiClientError ? e2.message : t("auth.errors.completeRegistrationFailed");
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  // ===== Step 3b: skip now → commit session → dashboard (restricted browsing) =====
  const handleSkipProfile = () => {
    const accessToken = heldSession?.accessToken;
    if (!accessToken) {
      setError(t("auth.errors.sessionExpiredReverify"));
      setStep("phone");
      return;
    }
    // Restricted browsing: the user has no password and no profile data yet.
    setProfileIncompleteFlag(true);
    try {
      window.localStorage.removeItem("masarx-has-password");
    } catch {
      // ignore storage errors
    }
    const minimalUser = normalizeUserProfile(heldSession);
    setAuthUser({
      ...minimalUser,
      phone: fullPhone,
      accountType: toApiType(accountType),
    });
    setAuthSession({
      accessToken,
      refreshToken: heldSession.refreshToken,
      expiresAt: heldSession.expiresAt,
      accountType: toApiType(accountType),
      phone: fullPhone,
    });
    toast.info(t("auth.errors.restrictedBrowsingEntered"));
    navigate("dashboard");
  };

  return (
    <div className="w-full">
      <div className="mb-6">
        <div className="lg:hidden mb-4 flex justify-center">
          <LogoMark size={56} />
        </div>
        <h1 className="text-2xl font-bold text-foreground">{t("auth.registerTitle")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("auth.registerSubtitle")}
        </p>
        {/* Step indicator (in-place, no page movement) */}
        <StepIndicator step={step} />
      </div>

      {step === "phone" && (
        <form onSubmit={handleSendCode} className="space-y-4">
          <AccountTypeToggle value={accountType} onChange={setAccountType} variant="cards" />

          <div className="space-y-2">
            <Label htmlFor="phone">{t("auth.phoneLabel")}</Label>
            <PhoneInput
              value={phone}
              onChange={setPhone}
              error={!!error && !isValidSaudiPhone(phone)}
            />
          </div>

          <label
            htmlFor="agree"
            className="flex items-start gap-2 text-xs text-muted-foreground cursor-pointer"
          >
            <Checkbox
              id="agree"
              checked={agree}
              onCheckedChange={(v) => setAgree(v === true)}
              className="mt-0.5"
            />
            <span>
              {t("auth.iAgreeTo")}{" "}
              <button
                type="button"
                className="text-primary hover:underline"
                onClick={(e) => {
                  // Prevent the surrounding <label htmlFor="agree"> from
                  // toggling the checkbox when the link is clicked.
                  e.preventDefault();
                  e.stopPropagation();
                  setTermsOpen(true);
                }}
              >
                {t("auth.termsOfUse")}
              </button>{" "}
              {t("auth.and")}{" "}
              <button
                type="button"
                className="text-primary hover:underline"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setPrivacyOpen(true);
                }}
              >
                {t("auth.privacyPolicy")}
              </button>{" "}
              {t("auth.termsPlatformSuffix")}
            </span>
          </label>

          {error && (
            <div className="rounded-lg bg-destructive/5 border border-destructive/20 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          <Button
            type="submit"
            size="lg"
            className="w-full gap-2 text-base font-semibold h-12"
            disabled={busy || !phoneStepValid}
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                {t("auth.confirmAndSendOtp")}
                <ArrowLeft className="h-4 w-4 rtl-flip" />
              </>
            )}
          </Button>
        </form>
      )}

      {step === "otp" && (
        <form onSubmit={handleVerifyOtp} className="space-y-4">
          <div className="rounded-xl bg-primary/5 border border-primary/10 p-4 text-center space-y-2">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Check className="h-5 w-5" />
            </div>
            <p className="text-sm font-medium text-foreground">
              {t("auth.otpSentTo")}
            </p>
            <p className="text-sm font-mono text-primary" dir="ltr">
              {fullPhone}
            </p>
            <button
              type="button"
              onClick={() => {
                setStep("phone");
                setCode("");
                setError(null);
              }}
              className="text-xs text-muted-foreground hover:text-primary underline"
            >
              {t("auth.editPhoneNumber")}
            </button>
          </div>

          <div className="space-y-2">
            <Label htmlFor="otp">{t("auth.otpCodeLabel")}</Label>
            <Input
              id="otp"
              type="text"
              dir="ltr"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) =>
                setCode(normalizeDigits(e.target.value).replace(/[^\d]/g, "").slice(0, 6))
              }
              placeholder="••••••"
              className="text-center text-xl tracking-[0.5em] font-semibold h-12"
              autoFocus
            />
          </div>

          {error && (
            <div className="rounded-lg bg-destructive/5 border border-destructive/20 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          <Button
            type="submit"
            size="lg"
            className="w-full gap-2 text-base font-semibold h-12"
            disabled={busy || !otpStepValid}
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                {t("auth.confirmCodeAndContinue")}
                <ArrowLeft className="h-4 w-4 rtl-flip" />
              </>
            )}
          </Button>
        </form>
      )}

      {step === "profile" && (
        <form onSubmit={handleCompleteProfile} className="space-y-4">
          <AvatarUpload accountType={accountType} />

          <div className="space-y-2">
            <Label htmlFor="name">{t("auth.fullNameLabel")}</Label>
            <Input
              id="name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={t("auth.fullNamePlaceholder")}
              autoComplete="name"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="email">{t("auth.emailLabel")}</Label>
            <Input
              id="email"
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              autoComplete="email"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">{t("auth.passwordLabel")}</Label>
            <div className="relative">
              <Input
                id="password"
                type={showPass ? "text" : "password"}
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(normalizeDigits(e.target.value))}
                placeholder="••••••••"
                autoComplete="new-password"
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                aria-label={showPass ? t("auth.hidePassword") : t("auth.showPassword")}
                tabIndex={-1}
              >
                {showPass ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            {/* Live password-strength checklist — 3 dots turn green as each
                backend rule (≥8 chars, ≥1 letter, ≥1 digit) is satisfied, so
                the user knows exactly what's missing before pressing save. */}
            <PasswordStrengthMeter
              hasLength={passHasLength}
              hasLetter={passHasLetter}
              hasDigit={passHasDigit}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirm-password">{t("auth.confirmPasswordLabel")}</Label>
            <Input
              id="confirm-password"
              type="password"
              dir="ltr"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(normalizeDigits(e.target.value))}
              placeholder={t("auth.confirmPasswordPlaceholder")}
              autoComplete="new-password"
            />
            {confirmPassword && password !== confirmPassword && (
              <p className="text-xs text-destructive">{t("auth.passwordMismatch")}</p>
            )}
          </div>

          {!isDemoMode() && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
              {t("auth.realRegisterBackendNotice")}
            </div>
          )}

          {error && (
            <div className="rounded-lg bg-destructive/5 border border-destructive/20 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          <Button
            type="submit"
            size="lg"
            className="w-full gap-2 text-base font-semibold h-12"
            disabled={busy}
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                {t("auth.saveAndCompleteRegister")}
                <Check className="h-4 w-4" />
              </>
            )}
          </Button>

          <div className="flex items-center gap-3 my-1">
            <Separator className="flex-1" />
            <span className="text-xs text-muted-foreground">{t("common.or")}</span>
            <Separator className="flex-1" />
          </div>

          <Button
            type="button"
            variant="outline"
            className="w-full gap-2 h-11"
            onClick={handleSkipProfile}
            disabled={busy}
          >
            {t("auth.skipNowCompleteLater")}
            <ArrowLeft className="h-4 w-4 rtl-flip" />
          </Button>
        </form>
      )}

      <div className="mt-6 text-center text-sm text-muted-foreground">
        {t("auth.alreadyHaveAccount")}{" "}
        <button
          type="button"
          onClick={() => navigate("login")}
          className="font-semibold text-primary hover:underline"
        >
          {t("auth.loginLink")}
        </button>
      </div>

      <div className="mt-8 pt-6 border-t border-border">
        <SecureFooter />
      </div>

      <LegalDocsDialog open={termsOpen} onOpenChange={setTermsOpen} doc="terms" />
      <LegalDocsDialog open={privacyOpen} onOpenChange={setPrivacyOpen} doc="privacy" />
    </div>
  );
}

/* ============================================================================
 * StepIndicator — shows the 3-step progress inline (no page movement).
 * ==========================================================================*/
function StepIndicator({ step }: { step: RegisterStep }) {
  const { t } = useTranslation();
  const steps: { id: RegisterStep; label: string }[] = [
    { id: "phone", label: t("auth.stepPhone") },
    { id: "otp", label: t("auth.stepOtp") },
    { id: "profile", label: t("auth.stepProfile") },
  ];
  const currentIndex = steps.findIndex((s) => s.id === step);
  return (
    <div className="flex items-center gap-1.5 mt-3">
      {steps.map((s, i) => {
        const done = i < currentIndex;
        const active = i === currentIndex;
        return (
          <div key={s.id} className="flex items-center gap-1.5">
            <div
              className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold transition-colors ${
                done
                  ? "bg-emerald-500 text-white"
                  : active
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground"
              }`}
            >
              {done ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
            </div>
            <span
              className={`text-[11px] ${
                active ? "font-semibold text-foreground" : "text-muted-foreground"
              }`}
            >
              {s.label}
            </span>
            {i < steps.length - 1 && (
              <div
                className={`h-px w-5 ${done ? "bg-emerald-400" : "bg-border"}`}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ============================================================================
 * NEW: AvatarUpload — for customer avatar or merchant store logo.
 * Saves the chosen data URL to localStorage so it persists across page navigation.
 * ==========================================================================*/
const AVATAR_STORAGE_KEY = "masar-x-avatar";

function loadStoredAvatar(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(AVATAR_STORAGE_KEY);
  } catch {
    return null;
  }
}

function AvatarUpload({ accountType }: { accountType: "merchant" | "customer" }) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<string | null>(loadStoredAvatar);
  const isMerchant = accountType === "merchant";
  const label = isMerchant ? t("auth.storeLogo") : t("auth.profilePicture");

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error(t("auth.errors.imageSizeMax5MB"));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      setPreview(dataUrl);
      try {
        window.localStorage.setItem(AVATAR_STORAGE_KEY, dataUrl);
      } catch {
        // ignore storage errors
      }
      toast.success(t("auth.errors.imageSavedLocalToast"));
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="flex items-center gap-3">
      <div className="relative">
        <div className="h-16 w-16 rounded-full border-2 border-dashed border-border bg-muted flex items-center justify-center overflow-hidden">
          {preview ? (
            <img src={preview} alt={label} className="h-full w-full object-cover" />
          ) : (
            <Camera className="h-5 w-5 text-muted-foreground" />
          )}
        </div>
        <label
          htmlFor="avatar-upload"
          className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground cursor-pointer shadow-sm hover:bg-primary/90"
          title={t("auth.uploadLabel", { label })}
        >
          <Plus className="h-3.5 w-3.5" />
        </label>
        <input
          id="avatar-upload"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={handleFile}
          className="hidden"
        />
      </div>
      <div>
        <p className="text-sm font-medium text-foreground">{label}</p>
        <p className="text-[11px] text-muted-foreground">
          {t("auth.avatarHelpText")}
        </p>
      </div>
    </div>
  );
}

/* ============================================================================
 * PasswordStrengthMeter — 3 interactive dots that turn green as each backend
 * rule (≥8 chars, ≥1 letter, ≥1 digit) is satisfied. Replaces the old static
 * hint so the user gets immediate, specific feedback while typing.
 * ==========================================================================*/
function PasswordStrengthMeter({
  hasLength,
  hasLetter,
  hasDigit,
}: {
  hasLength: boolean;
  hasLetter: boolean;
  hasDigit: boolean;
}) {
  const { t } = useTranslation();
  const checks = [
    { ok: hasLength, label: t("auth.passRuleLength") },
    { ok: hasLetter, label: t("auth.passRuleLetter") },
    { ok: hasDigit, label: t("auth.passRuleDigit") },
  ];
  return (
    <div className="flex flex-col gap-1.5 pt-1">
      {checks.map((c, i) => (
        <div key={i} className="flex items-center gap-2">
          <span
            className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold transition-colors ${
              c.ok
                ? "bg-emerald-500 text-white"
                : "bg-muted text-muted-foreground"
            }`}
            aria-hidden={false}
            aria-label={c.label}
          >
            {c.ok ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : "•"}
          </span>
          <span
            className={`text-[11px] ${
              c.ok ? "text-emerald-600 font-medium" : "text-muted-foreground"
            }`}
          >
            {c.label}
          </span>
        </div>
      ))}
    </div>
  );
}
