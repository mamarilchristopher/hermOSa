import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import "./themes.css";
import "./dark.css";
import { VERSION } from "@/lib/version";
import { cookies } from "next/headers";
import { RegisterSW } from "@/components/Hermosapp";
import { VersionGuard } from "@/components/VersionGuard";
import { NavProgress } from "@/components/NavProgress";
import { Suspense } from "react";

const sans = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = {
  title: process.env.NEXT_PUBLIC_HERMOSA_ENV === "test" ? "TEST · Hermosa OS" : "Hermosa OS",
  description: "Internal operations system for Hermosa Aesthetics",
  robots: { index: false, follow: false },
  // Hermosapp (v0.55): installable on Android and iPhone home screens.
  manifest: "/manifest.webmanifest",
  applicationName: "Hermosapp",
  appleWebApp: { capable: true, title: "Hermosapp", statusBarStyle: "default" },
  icons: { icon: "/app-icons/icon-192.png", apple: "/app-icons/apple-touch-icon.png" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#faf7f2" };

// Test app (CHRIS Dec 3): the test copy of Hermosa OS is built with NEXT_PUBLIC_HERMOSA_ENV=test and its own database.
const IS_TEST = process.env.NEXT_PUBLIC_HERMOSA_ENV === "test";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Light / dark mode remembered per device (v0.48).
  const mode = (await cookies()).get("mode")?.value === "dark" ? "dark" : "light";
  return (
    <html lang="en" className={sans.variable} data-theme="ivory" data-mode={mode}>
      <body className={IS_TEST ? "is-test-app" : undefined}>
        {IS_TEST && (
          <div className="test-app-banner" role="note">
            <strong>TEST APP</strong> · fake demo data · nothing here changes the real Hermosa OS
          </div>
        )}
        <VersionGuard />
        {/* v0.106.8: app-style page changes. The current page stays visible under a see-through veil while the next loads. */}
        <Suspense fallback={null}><NavProgress /></Suspense>
        {children}
        <RegisterSW />
        <footer className="build-note" title="The code version this page is running">
          Hermosa OS v{VERSION} · {process.env.NEXT_PUBLIC_BUILD_SHA} · updated {process.env.NEXT_PUBLIC_BUILD_TIME} · {process.env.NEXT_PUBLIC_BUILD_HOST}{IS_TEST ? " · TEST APP" : ""}
        </footer>
      </body>
    </html>
  );
}
