import { connection } from "next/server";
import "./globals.css";
import { LocaleProvider } from "@aia/ui/components/locale-provider";
export const metadata = {
  title: "AIA Media",
  description: "Autódromo Internacional do Algarve · Media library",
};
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  await connection();
  return (
    <html lang="en">
      <body>
        <LocaleProvider>{children}</LocaleProvider>
      </body>
    </html>
  );
}
