"use client";

import { useState } from "react";
import {
  Truck,
  Calculator,
  ShieldCheck,
  ArrowLeft,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { LogoMark } from "@/components/brand/Logo";
import { useTranslation } from "@/i18n";

const ONBOARDING_KEY = "masarx-onboarding-seen";

type Slide = {
  icon: React.ReactNode;
  titleKey: string;
  descKey: string;
  accent: string;
};

/**
 * First-run onboarding — 3 swipeable slides explaining Masar X before the user
 * reaches login. Played only once per browser (gated by localStorage).
 */
export function OnboardingScreens({ onDone }: { onDone?: () => void }) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);

  const slides: Slide[] = [
    {
      icon: <Truck className="h-8 w-8" />,
      titleKey: "onboarding.slide1Title",
      descKey: "onboarding.slide1Desc",
      accent: "from-[#FF8748] to-[#DC622F]",
    },
    {
      icon: <Calculator className="h-8 w-8" />,
      titleKey: "onboarding.slide2Title",
      descKey: "onboarding.slide2Desc",
      accent: "from-[#FFA26B] to-[#E8733D]",
    },
    {
      icon: <ShieldCheck className="h-8 w-8" />,
      titleKey: "onboarding.slide3Title",
      descKey: "onboarding.slide3Desc",
      accent: "from-[#DC622F] to-[#B94A20]",
    },
  ];

  const finish = () => {
    try {
      window.localStorage.setItem(ONBOARDING_KEY, "1");
    } catch {
      // ignore storage errors
    }
    onDone?.();
  };

  const isLast = index === slides.length - 1;
  const slide = slides[index];

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-gradient-to-b from-[#241610] to-[#101113] text-white">
      {/* Skip button */}
      <div className="flex justify-end p-4">
        <button
          type="button"
          onClick={finish}
          className="rounded-full px-3 py-1 text-xs font-medium text-white/80 hover:bg-white/10 hover:text-white"
        >
          {t("onboarding.skip")}
        </button>
      </div>

      {/* Slide content */}
      <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
        <div
          className={`mb-8 flex h-24 w-24 items-center justify-center rounded-3xl bg-gradient-to-br ${slide.accent} shadow-2xl shadow-black/30`}
        >
          {slide.icon}
        </div>
        <h2 className="mb-3 text-2xl font-extrabold leading-snug">
          {t(slide.titleKey)}
        </h2>
        <p className="max-w-xs text-sm leading-relaxed text-white/85">
          {t(slide.descKey)}
        </p>
      </div>

      {/* Dots */}
      <div className="flex items-center justify-center gap-2 pb-2">
        {slides.map((_, i) => (
          <span
            key={i}
            className={`h-1.5 rounded-full transition-all ${
              i === index ? "w-6 bg-white" : "w-1.5 bg-white/40"
            }`}
          />
        ))}
      </div>

      {/* Actions */}
      <div className="flex items-center gap-3 p-6">
        {index > 0 && (
          <Button
            type="button"
            variant="ghost"
            className="flex-1 text-white hover:bg-white/10"
            onClick={() => setIndex((i) => i - 1)}
          >
            {t("onboarding.previous")}
          </Button>
        )}
        {isLast ? (
          <Button
            type="button"
            className="flex-[2] gap-2 bg-white text-[#B94A20] hover:bg-white/90"
            onClick={finish}
          >
            {t("onboarding.startNow")}
            <Check className="h-4 w-4" />
          </Button>
        ) : (
          <Button
            type="button"
            className="flex-[2] gap-2 bg-white text-[#B94A20] hover:bg-white/90"
            onClick={() => setIndex((i) => i + 1)}
          >
            {t("onboarding.next")}
            <ArrowLeft className="h-4 w-4 rtl-flip" />
          </Button>
        )}
      </div>

      <div className="flex items-center justify-center gap-2 pb-6">
        <LogoMark size={20} />
        <span className="text-[10px] font-semibold tracking-widest text-white/70">
          MASAR X
        </span>
      </div>
    </div>
  );
}

/** Whether onboarding has already been seen (so we skip straight to login). */
export function onboardingAlreadySeen(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(ONBOARDING_KEY) === "1";
  } catch {
    return false;
  }
}
