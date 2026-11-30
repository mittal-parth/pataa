import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ThemeProvider } from "@/components/theme-provider";
import { GeistSans } from "geist/font/sans";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pataa",
  description: "Guide a delivery driver from a familiar spot to your door.",
  icons: { icon: "/pataa-192.png", apple: "/pataa-192.png" },
};

/** Applies the shared application theme. */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={GeistSans.variable}><ThemeProvider>{children}</ThemeProvider></body>
    </html>
  );
}
