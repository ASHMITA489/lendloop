import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { Header, HeaderFallback } from "@/components/layout/Header";
import { ConvexClientProvider } from "@/components/providers/ConvexClientProvider";
import { Spinner } from "@/components/ui/states";
import { ToastProvider } from "@/components/ui/toast";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "LendLoop: Borrow what you need. Lend what you don't.",
  description: "A neighborhood tool-lending board.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <ClerkProvider signInUrl="/sign-in" signUpUrl="/sign-up">
          <ConvexClientProvider>
            <ToastProvider>
              <Suspense fallback={<HeaderFallback />}>
                <Header />
              </Suspense>
              <main className="flex-1">
                <Suspense fallback={<Spinner />}>{children}</Suspense>
              </main>
              <footer className="border-t border-stone-200 py-6 text-center text-xs text-stone-500">
                LendLoop · a fictional neighborhood tool library
              </footer>
            </ToastProvider>
          </ConvexClientProvider>
        </ClerkProvider>
      </body>
    </html>
  );
}
