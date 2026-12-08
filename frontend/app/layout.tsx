import type { Metadata, Viewport } from "next";
import "./globals.css";
import "katex/dist/katex.min.css";
import { HeaderSecondaryActions } from "@/components/HeaderSecondaryActions";

export const metadata: Metadata = {
  title: "Research Assistant",
  description:
    "AI-powered structured summarization and grounded Q&A for research papers.",
  manifest: "/manifest.webmanifest",
  applicationName: "Research Assistant",
  appleWebApp: {
    capable: true,
    title: "Research Assistant",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/favicon.png",
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#16171a",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full" suppressHydrationWarning>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                if (localStorage.theme === 'dark') {
                  document.documentElement.classList.add('dark');
                } else {
                  document.documentElement.classList.remove('dark');
                }
              } catch (_) {}
            `,
          }}
        />
      </head>
      <body className="min-h-screen h-dvh bg-bg-base text-text-primary antialiased flex flex-col overflow-hidden transition-colors duration-150">
        <header className="standalone-safe-header h-14 sm:h-16 border-b border-border-subtle bg-surface-panel flex-shrink-0 z-10 shadow-sm transition-colors duration-150">
          <div className="w-full px-3 sm:px-6 lg:px-8 h-full flex items-center justify-between gap-2 min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-base sm:text-xl font-bold tracking-tight text-blue-600 dark:text-accent-blue">
                Research{" "}
                <span className="font-medium text-slate-700 dark:text-text-primary">
                  Assistant
                </span>
              </span>
            </div>
            <div data-testid="top-bar-actions" className="flex shrink-0 items-center gap-1.5">
              <HeaderSecondaryActions />
            </div>
          </div>
        </header>

        <main className="flex-1 min-h-0 w-full overflow-hidden flex flex-col">
          {children}
        </main>
      </body>
    </html>
  );
}
