import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "DropTracker — аналитика Shopify-конкурентов",
  description: "Бестселлеры, новые товары и оценка выручки Shopify-магазинов",
};

const NAV = [
  { href: "/", label: "Магазины" },
  { href: "/niches", label: "Ниши" },
  { href: "/research", label: "Поиск товаров" },
  { href: "/events", label: "События" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body className="min-h-screen">
        <header className="border-b border-zinc-800 bg-zinc-950/80 backdrop-blur">
          <div className="mx-auto flex max-w-7xl items-center gap-8 px-6 py-4">
            <Link href="/" className="text-lg font-semibold tracking-tight">
              Drop<span className="text-emerald-400">Tracker</span>
            </Link>
            <nav className="flex gap-5 text-sm text-zinc-400">
              {NAV.map((n) => (
                <Link key={n.href} href={n.href} className="hover:text-zinc-100">
                  {n.label}
                </Link>
              ))}
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-6 py-8">{children}</main>
      </body>
    </html>
  );
}
