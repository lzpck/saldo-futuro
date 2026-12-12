import type { Metadata } from "next";
import { Hanken_Grotesk } from "next/font/google";
import "./globals.css";

const hanken = Hanken_Grotesk({ variable: "--font-hanken-grotesk", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "Saldo Futuro",
  description: "Controle financeiro pessoal com projeção de saldo.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={`${hanken.variable} h-full antialiased`}>
      <head>
        {/* Ícones Material Symbols, usados na tela de Lançamentos. */}
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@300..600,0..1&display=swap" />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
