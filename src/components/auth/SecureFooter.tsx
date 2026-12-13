"use client";

import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useTranslation } from "@/i18n";
import { LegalDocsDialog } from "@/components/common/LegalDocsDialog";

/**
 * Footer shown at the bottom of auth forms.
 * Reads "تسجيل دخول آمن ومشفّر" + privacy + terms links.
 * The terms/privacy links open in-app LegalDocsDialogs instead of dead
 * `href="#"` anchors, so the legal content is reachable before signup.
 */
export function SecureFooter() {
  const { t } = useTranslation();
  const [termsOpen, setTermsOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="h-4 w-4 text-primary" />
        <span>{t("auth.secureLoginFooter")}</span>
      </div>
      <p className="text-center text-[10px] leading-relaxed text-muted-foreground/80">
        {t("auth.termsAgreementPrefix")}{" "}
        <button
          type="button"
          className="underline hover:text-primary"
          onClick={() => setTermsOpen(true)}
        >
          {t("auth.termsOfUse")}
        </button>{" "}
        {t("auth.and")}{" "}
        <button
          type="button"
          className="underline hover:text-primary"
          onClick={() => setPrivacyOpen(true)}
        >
          {t("auth.privacyPolicy")}
        </button>{" "}
        {t("auth.termsAgreementSuffix")}
      </p>
      <LegalDocsDialog open={termsOpen} onOpenChange={setTermsOpen} doc="terms" />
      <LegalDocsDialog open={privacyOpen} onOpenChange={setPrivacyOpen} doc="privacy" />
    </div>
  );
}
