import Image from "next/image";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/lib/auth/dal";
import { isPasswordSet, validateSession } from "@/lib/auth/sessions";
import { getDb } from "@/lib/db/connection";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const db = getDb();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (validateSession(db, token)) redirect("/");

  return (
    <main className="flex min-h-screen items-center justify-center bg-rail px-4">
     <div aria-hidden className="pointer-events-none fixed inset-x-0 bottom-0 h-1/2 bg-[url(/guilhoche-claro.svg)] bg-[length:160px_56px] opacity-60 [mask-image:linear-gradient(to_top,black,transparent)]" />
     <div className="relative w-full max-w-sm">
      <div className="mb-8 text-center">
        <Image src="/logo/empilhado-cor-escuro.svg" alt="Saldo Futuro" width={180} height={100} priority className="mx-auto" />
        <p className="mt-3 text-sm font-semibold text-rail-ink">
          {isPasswordSet(db) ? "Digite sua senha para entrar." : "Primeiro acesso: crie a senha do app."}
        </p>
      </div>
      <LoginForm firstAccess={!isPasswordSet(db)} />
     </div>
    </main>
  );
}
