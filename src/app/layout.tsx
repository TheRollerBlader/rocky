import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import "./globals.css";

const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], axes: ["wdth"] });

export const metadata: Metadata = {
  title: "Rocky — American Rocketry Challenge",
  description: "Rocky is a scratch-built rocket for the 2027 American Rocketry Challenge, tuned to 800 feet.",
  authors: [{ name: "Krish Bharadiya" }],
  creator: "Krish Bharadiya",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={archivo.variable}>
      <body>{children}</body>
    </html>
  );
}
