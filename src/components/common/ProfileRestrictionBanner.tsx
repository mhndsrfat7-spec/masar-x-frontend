"use client";

import { AlertTriangle, ArrowLeft } from "lucide-react";
import { useRouterStore } from "@/store/routerStore";
import { useAuthStore } from "@/store/authStore";
import {
  isProfileRestricted,
  getMissingProfileFields,
  type MissingField,
} from "@/lib/profileCompletion";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/i18n";

/**
 * Persistent top banner — shown across every dashboard screen while the user
 * is restricted (skipped registration profile step OR missing verification
 * fields). Lists the exact fields still needed and routes to the Profile page
 * to finish them, so the user always knows what blocks shipping.
 */
export function ProfileRestrictionBanner() {
  const navigate = useRouterStore((s) => s.navigate);
  const user = useAuthStore((s) => s.user);
  const session = useAuthStore((s) => s.session);
  const { t } = useTranslation();

  // Only show when authenticated and restricted.
  if (!session?.accessToken) return null;
  if (!isProfileRestricted(user)) return null;

  const missing = getMissingProfileFields(user);
  const fieldLabel: Record<MissingField, string> = {
    fullName: t("restriction.fieldFullName"),
    nationalId: t("restriction.fieldNationalId"),
    city: t("restriction.fieldCity"),
    address: t("restriction.fieldAddress"),
    storeName: t("restriction.fieldStoreName"),
    crNumber: t("restriction.fieldCrNumber"),
  };

  return (
    <div className="border-b border-amber-200 bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10">
      <div className="mx-auto w-full max-w-7xl px-4 py-2.5 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-200/60 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300 mt-0.5">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div className="space-y-1">
              <p className="text-xs sm:text-sm text-amber-900 dark:text-amber-200 leading-relaxed">
                {t("restriction.bannerText")}
              </p>
              {missing.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {missing.map((f) => (
                    <span
                      key={f}
                      className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-amber-800 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30"
                    >
                      {fieldLabel[f]}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
          <Button
            size="sm"
            className="gap-1.5 shrink-0 bg-amber-600 text-white hover:bg-amber-700"
            onClick={() => navigate("profile")}
          >
            {t("restriction.completeDataNow")}
            <ArrowLeft className="h-3.5 w-3.5 rtl-flip" />
          </Button>
        </div>
      </div>
    </div>
  );
}
