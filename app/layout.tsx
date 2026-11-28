import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "EduCore — образованието на България",
  description: "Намери училища и университети в цяла България.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="bg">
      <body>{children}</body>
    </html>
  );
}
