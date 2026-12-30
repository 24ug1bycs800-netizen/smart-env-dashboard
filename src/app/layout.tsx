import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Environmental Observatory · Monitoring Dashboard",
  description: "Monitor air quality, noise, electricity demand and waste in Berlin and Bengaluru, with sustainability scores and evidence-based event alerts.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
