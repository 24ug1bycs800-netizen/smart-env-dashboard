import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Smart Environmental Monitoring Observatory",
  description: "Explore environmental conditions, data provenance, and policy scenarios for Berlin and Bengaluru.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
