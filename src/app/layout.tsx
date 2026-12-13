import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as SonnerToaster } from "@/components/ui/sonner";
import { ServiceWorkerRegistration } from "@/components/common/ServiceWorkerRegistration";
import { TokenManagerBootstrap } from "@/components/common/TokenManagerBootstrap";
import { ThemeProvider } from "@/components/common/ThemeProvider";
import { LanguageProvider } from "@/i18n";

const siteUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://msarex.com";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "مسار إكس | Masar X — منصة الشحن السعودية",
  description:
    "منصة شحن سعودية موحدة لإدارة شحناتك مع كافة شركات الشحن المحلية والدولية من مكان واحد.",
  keywords: [
    "مسار اكس",
    "Masar X",
    "شحن",
    "السعودية",
    "شحنات",
    "logistics",
    "shipping",
    "KSA",
  ],
  authors: [{ name: "Masar X" }],
  icons: {
    icon: [
      { url: "/mw-app-icon.svg", type: "image/svg+xml" },
      { url: "/mw-app-icon.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/mw-app-icon.png", sizes: "512x512" }],
  },
  manifest: "/manifest.webmanifest",
  // iOS / Android standalone PWA behaviour (Android uses the manifest; iOS
  // Safari still relies on these apple-* meta tags for "Add to Home Screen").
  other: {
    "mobile-web-app-capable": "yes",
    "apple-mobile-web-app-capable": "yes",
    "apple-mobile-web-app-status-bar-style": "default",
    "apple-mobile-web-app-title": "مسار إكس",
    "application-name": "مسار إكس",
  },
  openGraph: {
    title: "مسار إكس | Masar X",
    description: "شحنك أدق، وأعمالك أسرع",
    siteName: "Masar X",
    type: "website",
    locale: "ar_SA",
    url: siteUrl,
  },
};

// viewport export (Next 16): viewportFit=cover activates the env(safe-area-*)
// paddings already present on the bottom nav and fixed bars on notched devices.
// themeColor follows the active color scheme so browser chrome matches the app.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F4EF" },
    { media: "(prefers-color-scheme: dark)", color: "#101113" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <body className="font-sans antialiased bg-background text-foreground">
        {/* ThemeProvider applies the `.dark` class on <html> (next-themes), activating
            the dark palette defined in globals.css. attribute="class" + enableSystem
            gives Light / Dark / System modes; suppressHydrationWarning on <html> above
            is required because next-themes injects the class before hydration. */}
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <LanguageProvider>{children}</LanguageProvider>
        </ThemeProvider>
        <ServiceWorkerRegistration />
        <TokenManagerBootstrap />
        <Toaster />
        <SonnerToaster position="top-center" richColors />
        {/* Vercel observability: page views / visitors (Analytics) and real-user
            Core Web Vitals (Speed Insights). Zero-config on Vercel deployments;
            inert locally. */}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
