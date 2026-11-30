import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import NavBar from "./components/NavBar";
import "./globals.css";

// Bundled, not next/font/google: that downloads at build time and failed
// intermittently on Vercel (see ./fonts/README.md). Same families, weights and variables.
const inter = localFont({
  src: "./fonts/inter-latin.woff2",
  weight: "300 600",
  display: "swap",
  variable: "--font-inter",
});

const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin.woff2",
  weight: "400 500",
  display: "swap",
  variable: "--font-jetbrains-mono",
});

export const metadata: Metadata = {
  title: "Project Sunday",
  description: "Your personal AI assistant",
  applicationName: "Project Sunday",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Project Sunday" },
};

export const viewport: Viewport = {
  themeColor: "#121110",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // With the keyboard open the page itself gets shorter, so a bottom-pinned
  // composer rises above the keys instead of hiding behind them.
  interactiveWidget: "resizes-content",
  // maximumScale removed — pinch-to-zoom is an a11y requirement.
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body>
        <NavBar />
        <main style={{
          minHeight: "calc(100dvh - var(--nav-top-total) - var(--nav-bottom-h) - var(--safe-area-bottom))",
          paddingBottom: "calc(var(--nav-bottom-h) + var(--safe-area-bottom))",
        }}>{children}</main>
      </body>
    </html>
  );
}