"use client";

import { ShieldCheck, ArrowLeft } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useRouterStore } from "@/store/routerStore";
import { useAuthStore } from "@/store/authStore";
import {
  isProfileRestricted,
  getMissingProfileFields,
  type MissingField,
} from "@/lib/profileCompletion";
import { useTranslation } from "@/i18n";

/**
 * Verification gate modal.
 *
 * Pops up whenever a restricted user tries to create a shipment (button in the
 * dashboard, the top bar, "ship with this quote" on the landing calculator,
 * or landing on CreateShipmentPage). Explains why verification is required,
 * lists the exact fields this user is still missing, and routes them to the
 * Profile page to finish — or lets them dismiss and keep browsing only.
 */
export function ProfileRestrictionModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const navigate = useRouterStore((s) => s.navigate);
  const user = useAuthStore((s) => s.user);
  const { t } = useTranslation();

  const missing = getMissingProfileFields(user);
  const fieldLabel: Record<MissingField, string> = {
    fullName: t("restriction.fieldFullName"),
    nationalId: t("restriction.fieldNationalId"),
    city: t("restriction.fieldCity"),
    address: t("restriction.fieldAddress"),
    storeName: t("restriction.fieldStoreName"),
    crNumber: t("restriction.fieldCrNumber"),
  };

  const goProfile = () => {
    onOpenChange(false);
    navigate("profile");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <ShieldCheck className="h-7 w-7" />
          </div>
          <DialogTitle className="text-center text-lg font-bold">
            {t("restriction.modalTitle")}
          </DialogTitle>
          <DialogDescription className="text-center text-sm leading-relaxed text-muted-foreground">
            {t("restriction.modalDesc")}
          </DialogDescription>
        </DialogHeader>

        {missing.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-500/30 dark:bg-amber-500/10">
            <p className="mb-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
              {t("restriction.missingTitle")}
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {missing.map((f) => (
                <li
                  key={f}
                  className="rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30"
                >
                  {fieldLabel[f]}
                </li>
              ))}
            </ul>
          </div>
        )}

        <DialogFooter className="flex-col gap-2 sm:flex-col">
          <Button className="w-full gap-2" onClick={goProfile}>
            {t("restriction.goProfile")}
            <ArrowLeft className="h-4 w-4 rtl-flip" />
          </Button>
          <Button
            variant="ghost"
            className="w-full"
            onClick={() => onOpenChange(false)}
          >
            {t("restriction.keepBrowsing")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Convenience hook: open state + whether the user is currently restricted. */
export function useProfileRestrictionGate() {
  const user = useAuthStore((s) => s.user);
  const restricted = isProfileRestricted(user);
  return { restricted, missing: getMissingProfileFields(user) };
}
