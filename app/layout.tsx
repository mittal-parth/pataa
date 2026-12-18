import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ThemeProvider } from "@/components/theme-provider";
import { GeistSans } from "geist/font/sans";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pataa",
  description: "Pataa’s AI voice assistant gives delivery drivers context-aware directions over the phone, from the map pin to your door.",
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
