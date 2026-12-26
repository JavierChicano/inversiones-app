import { headers } from "next/headers";
import { Geist, Geist_Mono, Newsreader } from "next/font/google";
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

// Serif de la marca y de los titulares de la página de inicio (utilidad `font-display`)
const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  axes: ["opsz"],
  display: "swap",
});

export const metadata = {
  title: "TrackStocks",
  description:
    "Página para ver de manera rápida el dashboard de tus inversiones.",
};

export default async function RootLayout({ children }) {
  // Nonce de esta petición (lo genera proxy.js). Leer las cabeceras hace que todas las páginas se
  // rendericen en cada petición y no al compilar: es imprescindible, porque una página generada
  // de antemano no puede llevar un nonce nuevo y la política bloquearía sus scripts.
  const nonce = (await headers()).get('x-nonce') || undefined;

  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        {/* Antes del primer pintado: importes ya difuminados si el modo privacidad estaba activo */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: PRIVACY_INIT_SCRIPT }} />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${newsreader.variable} antialiased`}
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
