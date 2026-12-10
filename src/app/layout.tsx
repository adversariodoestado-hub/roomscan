import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ErrorReporter } from "@/components/ErrorReporter";

export const metadata: Metadata = {
  title: { default: "RoomScan", template: "%s · RoomScan" },
  description: "Grave um vídeo do cômodo e receba um tour 3D para mostrar o imóvel.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#1f6f5c" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <ErrorReporter />
        {children}
      </body>
    </html>
  );
}
