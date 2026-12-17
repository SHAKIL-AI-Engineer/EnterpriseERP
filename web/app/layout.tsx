import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { Geist_Mono, Inter } from "next/font/google";
import "./globals.css";
import { resolveThemeClass, THEME_COOKIE } from "@/lib/theme";
import { ThemeProvider } from "@/components/theme-provider";
import { ThemeCookieSync } from "@/components/theme-cookie-sync";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/components/providers/auth-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
});


const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "HR Hub - Employee Management System",
  description: "Advanced Employee Management System built with Next.js",
  icons: {
    icon: "/hrhub.png",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cookieStore = await cookies();
  const headerStore = await headers();
  const preference = cookieStore.get(THEME_COOKIE)?.value;
  const prefersDark =
    headerStore.get("sec-ch-prefers-color-scheme") === "dark";
  const themeClass = resolveThemeClass(preference, prefersDark);

  return (
    <html
      lang="en"
      className={cn(themeClass, "font-sans", inter.variable)}
      suppressHydrationWarning
      style={{ colorScheme: themeClass }}
    >
      <body
        className={`${geistMono.variable} antialiased`}
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <ThemeCookieSync />
          <AuthProvider>
            <TooltipProvider>{children}</TooltipProvider>
            <Toaster richColors />
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
