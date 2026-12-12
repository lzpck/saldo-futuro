"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/actions/auth";

const icon = "material-symbols-outlined";

const ITEMS = [
  { href: "/", label: "Resumo Geral", short: "Resumo", icon: "space_dashboard" },
  { href: "/lancamentos", label: "Lançamentos", short: "Lançamentos", icon: "receipt_long" },
  { href: "/relatorios", label: "Relatórios", short: "Relatórios", icon: "pie_chart" },
  { href: "/revisao", label: "Revisão de gastos", short: "Revisão", icon: "savings" },
  { href: "/simular", label: "Simular compras", short: "Simular", icon: "calculate" },
  { href: "/agenda", label: "Agenda", short: "Agenda", icon: "event_repeat" },
  { href: "/contas", label: "Contas", short: "Contas", icon: "account_balance" },
  { href: "/categorias", label: "Categorias", short: "Categorias", icon: "category" },
];

/** Os 4 destinos fixos, no desktop e na barra inferior; o resto fica em "Mais". */
const MAIN = ["/", "/lancamentos", "/agenda", "/contas"];

export function Nav() {
  const pathname = usePathname();
  // A tela de um cartão pertence a Contas.
  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href) || (href === "/contas" && pathname.startsWith("/cartoes"));
  const main = ITEMS.filter((i) => MAIN.includes(i.href));
  const more = ITEMS.filter((i) => !MAIN.includes(i.href));
  const moreActive = more.some((i) => isActive(i.href));
  const tab = (active: boolean) =>
    `flex flex-1 flex-col items-center gap-0.5 py-2 text-label-sm font-semibold transition-colors ${
      active ? "text-white" : "text-rail-muted hover:text-white"
    }`;

  const sideLink = (i: (typeof ITEMS)[number]) => {
    const active = isActive(i.href);
    return (
      <Link
        key={i.href}
        href={i.href}
        aria-current={active ? "page" : undefined}
        className={`flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors duration-150 ${
          active ? "bg-white/12 font-bold text-white" : "text-rail-ink hover:bg-white/8 hover:text-white"
        }`}
      >
        <span aria-hidden className={`${icon} text-[22px]`} style={{ fontVariationSettings: `"FILL" ${active ? 1 : 0}` }}>
          {i.icon}
        </span>
        {i.label}
      </Link>
    );
  };

  return (
    <>
      {/* Desktop: barra lateral */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col bg-rail text-rail-ink md:flex">
        <div className="flex h-20 items-center px-6">
          <Image src="/logo/horizontal-cor-escuro.svg" alt="Saldo Futuro" width={150} height={42} priority />
        </div>
        <nav aria-label="Principal" className="flex flex-col gap-1 px-3 pb-3 text-body-md font-semibold">
          {main.map(sideLink)}
          {/* Fechado, salvo quando a tela atual é uma destas; volta a fechar ao navegar. */}
          <details key={pathname} open={moreActive} className="group [&_summary::-webkit-details-marker]:hidden">
            <summary className="flex cursor-pointer list-none items-center gap-3 rounded-lg px-3 py-2.5 text-rail-ink transition-colors duration-150 hover:bg-white/8 hover:text-white">
              <span aria-hidden className={`${icon} text-[22px]`}>more_horiz</span>
              Mais
              <span aria-hidden className={`${icon} ml-auto text-[20px] transition-transform group-open:rotate-180`}>expand_more</span>
            </summary>
            <div className="mt-1 flex flex-col gap-1">{more.map(sideLink)}</div>
          </details>
        </nav>
        {/* Guilhochê: o único ornamento do menu, esmaecendo para cima. */}
        <div aria-hidden className="min-h-16 flex-1 bg-[url(/guilhoche-claro.svg)] bg-[length:160px_56px] opacity-45 [mask-image:linear-gradient(to_top,black,transparent)]" />
        <form action={logout} className="border-t border-rail-line p-3">
          <button className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-body-md font-semibold text-rail-muted transition-colors hover:bg-white/8 hover:text-white">
            <span aria-hidden className={`${icon} text-[22px]`}>logout</span>
            Sair
          </button>
        </form>
      </aside>

      {/* Mobile: barra inferior */}
      <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-[45] flex bg-rail md:hidden">
        {main.map((i) => {
          const active = isActive(i.href);
          return (
            <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined} className={tab(active)}>
              <span aria-hidden className={`${icon} text-[24px]`} style={{ fontVariationSettings: `"FILL" ${active ? 1 : 0}` }}>
                {i.icon}
              </span>
              {i.short}
            </Link>
          );
        })}
        <details key={pathname} className="relative flex flex-1 [&_summary::-webkit-details-marker]:hidden">
          <summary className={`${tab(moreActive)} w-full cursor-pointer list-none`}>
            <span aria-hidden className={`${icon} text-[24px]`}>more_horiz</span>
            Mais
          </summary>
          <div className="absolute bottom-full right-2 mb-2 flex w-60 flex-col gap-1 rounded-xl border border-outline-variant bg-white p-2 shadow-2xl">
            {more.map((i) => (
              <Link
                key={i.href}
                href={i.href}
                aria-current={isActive(i.href) ? "page" : undefined}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-body-md ${
                  isActive(i.href) ? "bg-surface-container-high font-bold text-primary" : "text-on-surface hover:bg-surface-container-high"
                }`}
              >
                <span aria-hidden className={`${icon} text-[20px]`}>{i.icon}</span>
                {i.label}
              </Link>
            ))}
            <form action={logout}>
              <button className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-body-md text-on-surface-variant hover:bg-surface-container-high">
                <span aria-hidden className={`${icon} text-[20px]`}>logout</span>
                Sair
              </button>
            </form>
          </div>
        </details>
      </nav>
    </>
  );
}
