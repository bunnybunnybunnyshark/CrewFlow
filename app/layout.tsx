import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CrewFlow | Field service scheduling",
  description: "Coordinate field service jobs, crews, parts and permits.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
