import type { Metadata, Viewport } from "next";

import { NOME_MARCA } from "@/lib/marca";

import "./globals.css";

export const metadata: Metadata = {
  title: NOME_MARCA,
  description: "Moderacao automatica de grupos de WhatsApp",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen bg-[#F4F6F9] text-[#1A2233] antialiased">{children}</body>
    </html>
  );
}
