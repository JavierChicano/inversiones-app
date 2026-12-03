import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/context/AuthContext";
import { CacheProvider } from "@/context/CacheContext";
import { PrivacyProvider } from "@/context/PrivacyContext";
import { PRIVACY_INIT_SCRIPT } from "@/lib/privacyMode";
import AuthModal from "@/components/AuthModal";
import Navbar from '@/components/Navbar';
import { Analytics } from "@vercel/analytics/next";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata = {
  title: "Dashboard Inversiones",
  description:
    "Página para ver de manera rápida el dashboard de tus inversiones.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        {/* Antes del primer pintado: importes ya difuminados si el modo privacidad estaba activo */}
        <script dangerouslySetInnerHTML={{ __html: PRIVACY_INIT_SCRIPT }} />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
        suppressHydrationWarning
      >
        <Analytics/>
        <AuthProvider>
          <CacheProvider>
            <PrivacyProvider>
              <Navbar />
              {children}
              <AuthModal />
            </PrivacyProvider>
          </CacheProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
