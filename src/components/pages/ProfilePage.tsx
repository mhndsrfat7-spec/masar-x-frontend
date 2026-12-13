"use client";

import { useState, useEffect } from "react";
import {
  User,
  Mail,
  Phone,
  MapPin,
  Building2,
  Save,
  Loader2,
  LogOut,
  Hash,
  CreditCard,
  Shield,
  Settings,
  Bell,
  Globe,
  KeyRound,
  Camera,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { useAuthStore } from "@/store/authStore";
import { authApi, isDemoMode, storesApi, normalizeUserProfile } from "@/lib/api/services";
import { ApiClientError } from "@/lib/api/client";
import {
  clearProfileRestriction,
  isProfileComplete,
  isProfileRestricted,
  isValidNationalId,
} from "@/lib/profileCompletion";
import {
  getPermissionState,
  isPushSupported,
  requestNotificationPermission,
  subscribeToPush,
  unsubscribeFromPush,
} from "@/lib/push";
import { usePublicData } from "@/hooks/useData";
import { PageHeader } from "@/components/common/PageHeader";
import { LanguageSwitcher } from "@/components/common/LanguageSwitcher";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { initials, isValidEmail, normalizeDigits } from "@/lib/format";
import { useTranslation } from "@/i18n";
import type { UserProfile } from "@/types/api";

type SubView = "main" | "security";

/**
 * Profile page — redesigned around clean identity cards, a security sub-screen,
 * and popup modals (PersonalDataModal / StoreDataModal / PasswordChangeModal)
 * instead of exposing input fields directly on the main page. All save logic
 * still flows through authApi.updateMe (→ PATCH /auth/me + PATCH /stores/me),
 * storesApi.update, and authApi.changePassword, so the backend contract is
 * unchanged.
 */
export function ProfilePage() {
  const { user, token, logout, accountType } = useAuth();
  const { t, locale } = useTranslation();
  const [subView, setSubView] = useState<SubView>("main");
  const [personalOpen, setPersonalOpen] = useState(false);
  const [storeOpen, setStoreOpen] = useState(false);

  const isIndividualAccount =
    accountType === "customer" ||
    user?.accountType === "INDIVIDUAL" ||
    user?.accountType === ("customer" as never) ||
    user?.role === "CUSTOMER";

  const verified = isProfileComplete(user);

  if (subView === "security") {
    return (
      <SecuritySubView
        onBack={() => setSubView("main")}
        user={user}
        token={token}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("profilePage.title")}
        description={t("profilePage.description")}
        action={
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 text-destructive hover:text-destructive"
            onClick={logout}
          >
            <LogOut className="h-4 w-4 rtl-flip" />
            {t("nav.logout")}
          </Button>
        }
      />

      {/* ===== Identity header card ===== */}
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          <div className="profile-cover-surface brand-wave-surface relative h-24 overflow-hidden">
            <div className="brand-wave-lines" aria-hidden="true">
              <svg viewBox="0 0 900 180" preserveAspectRatio="none">
                <path className="brand-wave-line brand-wave-line-one" d="M0 112 C150 35 270 165 430 98 S700 42 900 105" />
                <path className="brand-wave-line brand-wave-line-two" d="M0 142 C170 72 300 190 480 128 S730 72 900 132" />
              </svg>
            </div>
            <div className="pointer-events-none absolute -end-8 -top-16 h-44 w-44 rounded-full border border-white/10" />
            <div className="pointer-events-none absolute -end-1 -top-9 h-28 w-28 rounded-full border border-white/[0.07]" />
          </div>
          <div className="px-5 pb-5 -mt-10">
            <div className="flex flex-col sm:flex-row sm:items-end gap-4">
              <ProfileAvatar
                accountType={isIndividualAccount ? "customer" : "merchant"}
                name={user?.name}
              />
              <div className="flex-1 space-y-1 pt-2">
                <h2 className="text-xl font-bold text-foreground">
                  {user?.name ?? user?.fullName ?? t("nav.masarUser")}
                </h2>
                <p className="text-sm text-muted-foreground font-mono" dir="ltr">
                  {user?.phone ?? ""}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Badge
                    variant="outline"
                    className="bg-primary/5 text-primary border-primary/20"
                  >
                    {isIndividualAccount ? t("auth.customerBadge") : t("auth.merchantBadge")}
                  </Badge>
                  {verified ? (
                    <Badge className="gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-50 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30">
                      <CheckCircle2 className="h-3 w-3" />
                      {t("profilePage.verifiedBadge")}
                    </Badge>
                  ) : (
                    <Badge className="gap-1 bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-50 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30">
                      <AlertCircle className="h-3 w-3" />
                      {t("profilePage.needsVerificationBadge")}
                    </Badge>
                  )}
                  {user?.status === "ACTIVE" && (
                    <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200 dark:bg-green-500/10 dark:text-green-300 dark:border-green-500/30">
                      {t("common.activeStatus")}
                    </Badge>
                  )}
                </div>
              </div>
              <Button className="gap-2 self-start sm:self-end" onClick={() => setPersonalOpen(true)}>
                <User className="h-4 w-4" />
                {t("profilePage.editPersonalData")}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ===== Action cards grid ===== */}
      <div className={`grid grid-cols-1 gap-4 ${isIndividualAccount ? "lg:grid-cols-2" : "lg:grid-cols-2"}`}>
        {/* Personal data + national address */}
        <ActionCard
          icon={<User className="h-5 w-5" />}
          title={t("profilePage.personalDataCardTitle")}
          onEdit={() => setPersonalOpen(true)}
          rows={[
            { label: t("profilePage.fullNameLabel"), value: user?.name ?? user?.fullName },
            {
              label: t("profilePage.nationalIdLabel"),
              value: user?.nationalId ?? user?.nationalIdOrIqama,
              dir: "ltr",
            },
            { label: t("profilePage.cityLabel"), value: user?.city ?? user?.store?.city },
            {
              label: t("profilePage.shortCodeLabel"),
              value: user?.shortCode ?? user?.nationalShortCode ?? user?.store?.nationalShortCode,
              dir: "ltr",
            },
          ]}
        />

        {/* Store data — merchant only */}
        {!isIndividualAccount && (
          <ActionCard
            icon={<Building2 className="h-5 w-5" />}
            title={t("profilePage.storeDataCardTitle")}
            onEdit={() => setStoreOpen(true)}
            rows={[
              { label: t("profilePage.storeNameLabel"), value: user?.store?.name ?? user?.store?.storeName },
              {
                label: t("profilePage.crNumberLabel"),
                value: user?.store?.crNumber ?? user?.store?.commercialRegister,
                dir: "ltr",
              },
              {
                label: t("profilePage.vatNumberLabel"),
                value: user?.store?.vatNumber,
                dir: "ltr",
              },
              { label: t("profilePage.storeCityLabel"), value: user?.store?.city ?? user?.store?.cityNameAr },
            ]}
          />
        )}

        {/* Privacy & security → sub-screen */}
        <ActionCard
          icon={<Shield className="h-5 w-5" />}
          title={t("profilePage.securityCardTitle")}
          subtitle={t("profilePage.securityCardSubtitle")}
          onEdit={() => setSubView("security")}
          rows={[
            { label: t("profilePage.verifiedPhoneLabel"), value: user?.phone, dir: "ltr" },
            {
              label: t("profilePage.passwordStatusLabel"),
              value: hasPasswordSet() ? t("profilePage.passwordSet") : t("profilePage.passwordNotSet"),
            },
          ]}
        />

        {/* App settings: language + notifications + logout */}
        <Card>
          <CardContent className="p-5">
            <div className="mb-4 flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-primary">
                <Settings className="h-4 w-4" />
              </div>
              <h3 className="text-sm font-bold">{t("profilePage.quickSettingsTitle")}</h3>
            </div>
            <div className="space-y-1">
              <SettingRow
                icon={<Globe className="h-4 w-4" />}
                title={t("profilePage.languageSettingTitle")}
                desc={locale === "ar" ? t("common.arabic") : t("common.english")}
                action={<LanguageSwitcher variant="settings" />}
              />
              <PushNotificationsSettingRow token={token} />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ===== Popup modals ===== */}
      <PersonalDataModal
        open={personalOpen}
        onOpenChange={setPersonalOpen}
        user={user}
        onSave={async (patch) => {
          if (!token) throw new Error("not_authenticated");
          const saved = await authApi.updateMe(token, patch);
          // updateMe attaches a transient `storeUpdateFailed` flag when the
          // parallel store-address PATCH fails. Strip it before persisting
          // the user into the auth store — PersonalDataModal reads the flag
          // from the returned value to surface a partial-failure warning.
          const cleanUser = { ...saved } as UserProfile & { storeUpdateFailed?: boolean };
          delete cleanUser.storeUpdateFailed;
          useAuthStore.getState().update(normalizeUserProfile(cleanUser));
          if (isProfileComplete(useAuthStore.getState().user)) {
            clearProfileRestriction();
          }
          return saved;
        }}
      />
      <StoreDataModal
        open={storeOpen}
        onOpenChange={setStoreOpen}
        user={user}
        token={token}
      />
    </div>
  );
}

/* ============================================================================
 * SecuritySubView — account security overview + password change modal trigger.
 * ==========================================================================*/
function SecuritySubView({
  onBack,
  user,
  token,
}: {
  onBack: () => void;
  user: UserProfile | null;
  token: string | null;
}) {
  const { t } = useTranslation();
  const [pwdOpen, setPwdOpen] = useState(false);
  const passwordSet = hasPasswordSet();

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-primary"
      >
        <ChevronLeft className="h-4 w-4 rtl-flip" />
        {t("profilePage.backToProfile")}
      </button>

      <PageHeader
        title={t("profilePage.securityCardTitle")}
        description={t("profilePage.securityCardSubtitle")}
      />

      <Card>
        <CardContent className="p-5 space-y-3">
          <SecurityRow
            icon={<Phone className="h-4 w-4" />}
            ok
            title={t("profilePage.verifiedPhoneLabel")}
            desc={t("profilePage.verifiedPhoneDesc")}
            value={user?.phone}
            dir="ltr"
          />
          <Separator />
          <SecurityRow
            icon={<Shield className="h-4 w-4" />}
            ok
            title={t("profilePage.sessionSecurityLabel")}
            desc={t("profilePage.sessionSecurityDesc")}
          />
          <Separator />
          <SecurityRow
            icon={<KeyRound className="h-4 w-4" />}
            ok={passwordSet}
            title={t("profilePage.passwordStatusLabel")}
            desc={passwordSet ? t("profilePage.passwordSetDesc") : t("profilePage.passwordNotSetDesc")}
            value={passwordSet ? t("profilePage.passwordSet") : t("profilePage.passwordNotSet")}
          />
        </CardContent>
      </Card>

      <Button className="gap-2" onClick={() => setPwdOpen(true)}>
        <KeyRound className="h-4 w-4" />
        {passwordSet ? t("profilePage.changePasswordBtn") : t("profilePage.setPasswordBtn")}
      </Button>

      <PasswordChangeModal
        open={pwdOpen}
        onOpenChange={setPwdOpen}
        token={token}
        passwordAlreadySet={passwordSet}
      />
    </div>
  );
}

/* ============================================================================
 * PersonalDataModal — edit name, email, national id, city, short code, address.
 * Saves through onSave → authApi.updateMe (PATCH /auth/me + PATCH /stores/me in parallel).
 * ==========================================================================*/
function PersonalDataModal({
  open,
  onOpenChange,
  user,
  onSave,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  user: UserProfile | null;
  onSave: (patch: Partial<UserProfile>) => Promise<UserProfile | void>;
}) {
  const { t } = useTranslation();
  const { cities } = usePublicData();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [nationalId, setNationalId] = useState("");
  const [cityId, setCityId] = useState("");
  const [shortCode, setShortCode] = useState("");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);

  // Reset fields whenever the modal opens so it always reflects the latest user.
  useEffectOnOpen(open, () => {
    setName(user?.name ?? user?.fullName ?? "");
    setEmail(user?.email ?? "");
    setNationalId(user?.nationalId ?? user?.nationalIdOrIqama ?? "");
    setCityId(user?.cityId ?? user?.store?.cityId ?? "");
    setShortCode(user?.shortCode ?? user?.nationalShortCode ?? user?.store?.nationalShortCode ?? "");
    setAddress(user?.address ?? user?.store?.address ?? user?.store?.addressText ?? "");
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      toast.error(t("auth.errors.nameMin2"));
      return;
    }
    if (email && !isValidEmail(email)) {
      toast.error(t("auth.errors.invalidEmail"));
      return;
    }
    const natIdDigits = normalizeDigits(nationalId).replace(/\D/g, "");
    if (natIdDigits && !isValidNationalId(natIdDigits)) {
      toast.error(t("profilePage.errors.invalidNationalId"));
      return;
    }
    setBusy(true);
    try {
      // Resolve city name from the selected cityId so the UI shows it
      // immediately and isProfileComplete sees a non-empty city.
      const selectedCity = cities.find((c) => c.id === cityId);
      const saved = await onSave({
        name: name.trim(),
        fullName: name.trim(),
        email: email.trim() || undefined,
        nationalId: natIdDigits || undefined,
        nationalIdOrIqama: natIdDigits || undefined,
        cityId: cityId || undefined,
        city: selectedCity?.nameAr ?? selectedCity?.nameEn,
        shortCode: shortCode.trim() || undefined,
        nationalShortCode: shortCode.trim() || undefined,
        address: address.trim() || undefined,
      }) as (UserProfile | void) & { storeUpdateFailed?: boolean } | void;
      if (saved && typeof saved === "object" && saved.storeUpdateFailed) {
        // User record saved but the parallel store-address PATCH failed —
        // surface a partial-failure warning instead of a plain success toast.
        toast.warning(t("profilePage.errors.storeFieldsPartialFail"));
      } else {
        toast.success(t("profilePage.errors.profileUpdatedToast"));
      }
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : t("profilePage.errors.saveChangesFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <User className="h-5 w-5 text-primary" />
            {t("profilePage.personalDataModalTitle")}
          </DialogTitle>
          <DialogDescription>{t("profilePage.personalDataModalDesc")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSave} className="space-y-4">
          <ModalField icon={<User className="h-4 w-4" />} label={t("profilePage.fullNameLabel")}>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </ModalField>
          <ModalField icon={<Mail className="h-4 w-4" />} label={t("profilePage.emailLabel")}>
            <Input type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} />
          </ModalField>
          <ModalField icon={<Hash className="h-4 w-4" />} label={t("profilePage.nationalIdLabel")}>
            <Input
              dir="ltr"
              inputMode="numeric"
              value={nationalId}
              onChange={(e) => setNationalId(normalizeDigits(e.target.value).replace(/[^\d]/g, "").slice(0, 10))}
              placeholder="1XXXXXXXXX"
            />
          </ModalField>
          <ModalField icon={<MapPin className="h-4 w-4" />} label={t("profilePage.cityLabel")}>
            <Select value={cityId} onValueChange={setCityId}>
              <SelectTrigger><SelectValue placeholder={t("landing.selectCity")} /></SelectTrigger>
              <SelectContent>
                {cities.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.nameAr}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ModalField>
          <ModalField icon={<Hash className="h-4 w-4" />} label={t("profilePage.shortCodeLabel")}>
            <Input
              dir="ltr"
              value={shortCode}
              onChange={(e) => setShortCode(e.target.value.toUpperCase())}
              placeholder="RRRD2929"
            />
          </ModalField>
          <ModalField icon={<MapPin className="h-4 w-4" />} label={t("profilePage.addressLabel")}>
            <Input value={address} onChange={(e) => setAddress(e.target.value)} />
          </ModalField>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={busy} className="gap-2">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              <Save className="h-4 w-4" />
              {t("profilePage.saveAndConfirmBtn")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ============================================================================
 * StoreDataModal — merchant store fields. Saves through storesApi.update.
 * ==========================================================================*/
function StoreDataModal({
  open,
  onOpenChange,
  user,
  token,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  user: UserProfile | null;
  token: string | null;
}) {
  const { t } = useTranslation();
  const { cities } = usePublicData();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [cityId, setCityId] = useState("");
  const [address, setAddress] = useState("");
  const [crNumber, setCrNumber] = useState("");
  const [vatNumber, setVatNumber] = useState("");
  const [busy, setBusy] = useState(false);

  useEffectOnOpen(open, () => {
    setName(user?.store?.name ?? user?.store?.storeName ?? "");
    setPhone(user?.store?.phone ?? user?.store?.whatsappNumber ?? "");
    setCityId(user?.store?.cityId ?? "");
    setAddress(user?.store?.address ?? user?.store?.addressText ?? "");
    setCrNumber(user?.store?.crNumber ?? user?.store?.commercialRegister ?? "");
    setVatNumber(user?.store?.vatNumber ?? "");
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (name.trim().length < 2) {
      toast.error(t("auth.errors.nameMin2"));
      return;
    }
    const crDigits = normalizeDigits(crNumber).replace(/\D/g, "");
    if (crDigits && (crDigits.length < 4 || crDigits.length > 20)) {
      toast.error(t("profilePage.errors.invalidCrNumber"));
      return;
    }
    const vatDigits = normalizeDigits(vatNumber).replace(/\D/g, "");
    if (vatDigits && vatDigits.length !== 15) {
      toast.error(t("profilePage.errors.invalidVatNumber"));
      return;
    }
    setBusy(true);
    try {
      const selectedCity = cities.find((c) => c.id === cityId);
      await storesApi.update(token, {
        name: name.trim(),
        storeName: name.trim(),
        phone: phone.trim() || undefined,
        whatsappNumber: phone.trim() || undefined,
        cityId: cityId || undefined,
        city: selectedCity?.nameAr ?? selectedCity?.nameEn,
        address: address.trim() || undefined,
        addressText: address.trim() || undefined,
        crNumber: crDigits || undefined,
        commercialRegister: crDigits || undefined,
        vatNumber: vatDigits || undefined,
      });
      // Reflect the saved store on the auth user so isProfileComplete sees it.
      useAuthStore.getState().update({
        store: {
          ...(user?.store ?? {}),
          name: name.trim(),
          storeName: name.trim(),
          phone: phone.trim(),
          whatsappNumber: phone.trim(),
          cityId,
          city: selectedCity?.nameAr ?? selectedCity?.nameEn,
          address: address.trim(),
          addressText: address.trim(),
          crNumber: crDigits,
          commercialRegister: crDigits,
          vatNumber: vatDigits,
        },
      });
      if (isProfileComplete(useAuthStore.getState().user)) {
        clearProfileRestriction();
        toast.success(t("profilePage.errors.storeUpdatedFullAccessToast"));
      } else {
        toast.success(t("profilePage.errors.storeUpdatedToast"));
      }
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : t("profilePage.errors.saveStoreFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-primary" />
            {t("profilePage.storeDataModalTitle")}
          </DialogTitle>
          <DialogDescription>{t("profilePage.storeDataModalDesc")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSave} className="space-y-4">
          <ModalField icon={<Building2 className="h-4 w-4" />} label={t("profilePage.storeNameLabel")}>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </ModalField>
          <ModalField icon={<Phone className="h-4 w-4" />} label={t("profilePage.storePhoneLabel")}>
            <Input dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </ModalField>
          <ModalField icon={<MapPin className="h-4 w-4" />} label={t("profilePage.storeCityLabel")}>
            <Select value={cityId} onValueChange={setCityId}>
              <SelectTrigger><SelectValue placeholder={t("landing.selectCity")} /></SelectTrigger>
              <SelectContent>
                {cities.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.nameAr}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ModalField>
          <ModalField icon={<MapPin className="h-4 w-4" />} label={t("profilePage.storeAddressLabel")}>
            <Input value={address} onChange={(e) => setAddress(e.target.value)} />
          </ModalField>
          <ModalField icon={<Hash className="h-4 w-4" />} label={t("profilePage.crNumberLabel")}>
            <Input
              dir="ltr"
              inputMode="numeric"
              value={crNumber}
              onChange={(e) => setCrNumber(normalizeDigits(e.target.value).replace(/[^\d]/g, "").slice(0, 20))}
              placeholder="1234567890"
            />
          </ModalField>
          <ModalField icon={<CreditCard className="h-4 w-4" />} label={t("profilePage.vatNumberLabel")}>
            <Input
              dir="ltr"
              inputMode="numeric"
              value={vatNumber}
              onChange={(e) => setVatNumber(normalizeDigits(e.target.value).replace(/[^\d]/g, "").slice(0, 15))}
              placeholder="300000000000003"
            />
          </ModalField>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={busy} className="gap-2">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              <Save className="h-4 w-4" />
              {t("profilePage.saveStoreBtn")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ============================================================================
 * PasswordChangeModal — change/set password via authApi.changePassword.
 * currentPassword is optional for accounts that registered via OTP and skipped.
 * ==========================================================================*/
function PasswordChangeModal({
  open,
  onOpenChange,
  token,
  passwordAlreadySet,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  token: string | null;
  passwordAlreadySet: boolean;
}) {
  const { t } = useTranslation();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffectOnOpen(open, () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
  });

  const passHasLength = newPassword.length >= 8;
  const passHasLetter = /[A-Za-z]/.test(newPassword);
  const passHasDigit = /\d/.test(newPassword);
  const passwordStrong = passHasLength && passHasLetter && passHasDigit;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (passwordAlreadySet && !currentPassword) {
      toast.error(t("profilePage.errors.enterCurrentPassword"));
      return;
    }
    if (!passwordStrong) {
      toast.error(t("auth.errors.passwordNeedAll"));
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error(t("auth.errors.passwordMismatch"));
      return;
    }
    setBusy(true);
    try {
      // The backend marks currentPassword as .min(1).optional(): for accounts
      // that registered via OTP + skipped (no password yet) we send only
      // { newPassword }; otherwise we include currentPassword.
      await authApi.changePassword(token, {
        ...(passwordAlreadySet ? { currentPassword } : {}),
        newPassword,
      });
      try {
        window.localStorage.setItem("masarx-has-password", "1");
      } catch {
        // ignore storage errors
      }
      toast.success(t("profilePage.errors.passwordUpdatedToast"));
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : t("profilePage.errors.changePasswordFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-primary" />
            {passwordAlreadySet ? t("profilePage.changePasswordTitle") : t("profilePage.setPasswordTitle")}
          </DialogTitle>
          <DialogDescription>
            {passwordAlreadySet
              ? t("profilePage.changePasswordDesc")
              : t("profilePage.setPasswordDesc")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSave} className="space-y-4">
          {passwordAlreadySet && (
            <ModalField label={t("profilePage.currentPasswordLabel")}>
              <Input
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </ModalField>
          )}
          <ModalField label={t("profilePage.newPasswordLabel")}>
            <Input
              type="password"
              autoComplete="new-password"
              dir="ltr"
              value={newPassword}
              onChange={(e) => setNewPassword(normalizeDigits(e.target.value))}
            />
          </ModalField>
          <div className="flex flex-col gap-1.5">
            <PasswordCheck ok={passHasLength} label={t("auth.passRuleLength")} />
            <PasswordCheck ok={passHasLetter} label={t("auth.passRuleLetter")} />
            <PasswordCheck ok={passHasDigit} label={t("auth.passRuleDigit")} />
          </div>
          <ModalField label={t("profilePage.confirmNewPasswordLabel")}>
            <Input
              type="password"
              autoComplete="new-password"
              dir="ltr"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(normalizeDigits(e.target.value))}
            />
          </ModalField>
          {isDemoMode() && (
            <p className="rounded-md bg-amber-500/5 px-3 py-2 text-xs text-amber-700">
              {t("profilePage.changePasswordDemoNotice")}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={busy} className="gap-2">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("profilePage.confirmSavePasswordBtn")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ============================================================================
 * Small building blocks
 * ==========================================================================*/

function ActionCard({
  icon,
  title,
  subtitle,
  rows,
  onEdit,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  rows?: { label: string; value?: string; dir?: "ltr" | "rtl" }[];
  onEdit: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardContent className="p-5">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-primary">
              {icon}
            </div>
            <div>
              <h3 className="text-sm font-bold">{title}</h3>
              {subtitle && <p className="text-[11px] text-muted-foreground">{subtitle}</p>}
            </div>
          </div>
          <Button size="sm" variant="outline" className="gap-1.5" onClick={onEdit}>
            {t("profilePage.editBtn")}
            <ArrowLeft className="h-3.5 w-3.5 rtl-flip" />
          </Button>
        </div>
        {rows && rows.length > 0 && (
          <dl className="space-y-2">
            {rows.map((r, i) => (
              <div key={i} className="flex items-center justify-between gap-3 text-sm">
                <dt className="text-muted-foreground">{r.label}</dt>
                <dd className="font-medium text-foreground truncate" dir={r.dir}>
                  {r.value || <span className="text-muted-foreground/60">—</span>}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </CardContent>
    </Card>
  );
}

function ModalField({
  icon,
  label,
  children,
}: {
  icon?: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label className="flex items-center gap-1.5 text-muted-foreground">
        {icon}
        {label}
      </Label>
      {children}
    </div>
  );
}

function SecurityRow({
  icon,
  ok,
  title,
  desc,
  value,
  dir,
}: {
  icon: React.ReactNode;
  ok: boolean;
  title: string;
  desc: string;
  value?: string;
  dir?: "ltr" | "rtl";
}) {
  return (
    <div className="flex items-start gap-3">
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
          ok
            ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300"
            : "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300"
        }`}
      >
        {ok ? <Check className="h-4 w-4" /> : icon}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-foreground">{title}</p>
          {value && (
            <span className="text-xs font-mono text-muted-foreground" dir={dir}>
              {value}
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">{desc}</p>
      </div>
    </div>
  );
}

function SettingRow({
  icon,
  title,
  desc,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  desc: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="w-full flex items-center gap-3 p-2.5 rounded-lg hover:bg-muted/40 transition-colors text-start">
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-primary shrink-0">
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{desc}</p>
      </div>
      {action}
    </div>
  );
}

function PasswordCheck({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <span
        className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold transition-colors ${
          ok ? "bg-emerald-500 text-white" : "bg-muted text-muted-foreground"
        }`}
      >
        {ok ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : "•"}
      </span>
      <span className={`text-[11px] ${ok ? "text-emerald-600 font-medium" : "text-muted-foreground"}`}>
        {label}
      </span>
    </div>
  );
}

/* ============================================================================
 * PushNotificationsSettingRow — functional Web-Push toggle for the quick
 * settings card. Replaces the old dead (non-interactive) notifications row.
 * Uses the lib/push helpers: subscribeToPush/unsubscribeFromPush already
 * handle backend registration/removal alongside the browser subscription.
 * ==========================================================================*/
function PushNotificationsSettingRow({ token }: { token: string | null }) {
  const { t } = useTranslation();
  const [pushOn, setPushOn] = useState(false);
  const [busy, setBusy] = useState(false);

  // Initialize from the browser's current permission + subscription state.
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      if (!isPushSupported() || getPermissionState() !== "granted") return;
      try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        if (!cancelled) setPushOn(!!subscription);
      } catch {
        /* leave the toggle off when the check fails */
      }
    };
    void check();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleToggle = async (next: boolean) => {
    if (busy) {
      toast.info(t("profilePage.pushBusyToast"));
      return;
    }
    if (!token) return;

    setBusy(true);
    try {
      if (next) {
        if (!isPushSupported()) {
          toast.error(t("profilePage.pushUnsupportedToast"));
          return;
        }
        const permission = await requestNotificationPermission();
        if (permission !== "granted") {
          toast.error(t("profilePage.pushDeniedToast"));
          return;
        }
        const result = await subscribeToPush(token);
        if (result.ok) {
          setPushOn(true);
          toast.success(t("profilePage.pushEnableToast"));
        } else if (result.reason === "unsupported") {
          toast.error(t("profilePage.pushUnsupportedToast"));
        } else if (result.reason === "denied") {
          toast.error(t("profilePage.pushDeniedToast"));
        } else if (result.reason === "demo") {
          toast.info(t("notifications.toast.demoMode"));
        } else {
          toast.error(t("notifications.toast.subscribeFailed"));
        }
      } else {
        const result = await unsubscribeFromPush(token);
        if (result.ok) {
          setPushOn(false);
          toast.success(t("profilePage.pushDisableToast"));
        } else {
          toast.error(t("notifications.toast.subscribeFailed"));
        }
      }
    } catch (e) {
      console.warn("[ProfilePage] push notifications toggle failed", e);
      toast.error(
        e instanceof Error ? e.message : t("notifications.toast.subscribeFailed")
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingRow
      icon={<Bell className="h-4 w-4" />}
      title={t("profilePage.pushToggleTitle")}
      desc={t("profilePage.pushToggleDesc")}
      action={
        <Switch
          checked={pushOn}
          onCheckedChange={(v) => void handleToggle(v)}
          disabled={busy}
          aria-label={t("profilePage.pushToggleTitle")}
        />
      }
    />
  );
}

/* ============================================================================
 * ProfileAvatar — avatar with upload overlay (persists to localStorage).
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

function ProfileAvatar({
  accountType,
  name,
}: {
  accountType: "merchant" | "customer";
  name?: string;
}) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<string | null>(loadStoredAvatar);
  const label = accountType === "merchant" ? t("auth.storeLogo") : t("auth.profilePicture");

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
    <div className="relative shrink-0">
      <div className="h-20 w-20 rounded-full border-4 border-card bg-emerald-50 dark:bg-emerald-500/10 overflow-hidden flex items-center justify-center">
        {preview ? (
          <img src={preview} alt={label} className="h-full w-full object-cover" />
        ) : (
          <span className="text-primary text-2xl font-bold">{initials(name)}</span>
        )}
      </div>
      <label
        htmlFor="profile-avatar-upload"
        className="absolute bottom-0 end-0 flex h-7 w-7 items-center justify-center rounded-full bg-primary text-primary-foreground cursor-pointer shadow-md hover:bg-primary/90 transition-colors"
        title={t("auth.uploadLabel", { label })}
      >
        <Camera className="h-3.5 w-3.5" />
      </label>
      <input
        id="profile-avatar-upload"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleFile}
        className="hidden"
      />
    </div>
  );
}

/* ============================================================================
 * Helpers
 * ==========================================================================*/

/** Whether the user has set a password (vs. OTP-only with skip). */
function hasPasswordSet(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem("masarx-has-password") === "1";
  } catch {
    return true;
  }
}

/**
 * Run a reset callback when a Dialog opens. Keeps the modal fields in sync
 * with the latest user data on every open.
 */
function useEffectOnOpen(open: boolean, cb: () => void) {
  useEffect(() => {
    if (open) cb();
  }, [open]);
}
