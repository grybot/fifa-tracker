import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "WC26 Office Tote · Live Tracker",
  description: "Heidmar FC World Cup 2026 sweepstake — retro LED scoreboard.",
  robots: { index: false, follow: false },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
