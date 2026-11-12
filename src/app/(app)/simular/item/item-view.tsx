import Link from "next/link";
import type { FormView } from "@/components/form-page";
import { todayISO } from "@/lib/dates";
import { getDb } from "@/lib/db/connection";
import { listCategories } from "@/lib/repos/categories";
import { decodeScenario } from "@/lib/scenario";
import { resolveChoices } from "@/lib/simulation";
import { ItemForm } from "./item-form";

/** Formulário de item do Cenário: o Cenário vem da URL (`c`) e o item a editar, de `i`; sem `i` é um item novo. */
export function itemView(params: { c?: string; i?: string }): FormView {
  const today = todayISO();
  const decoded = decodeScenario(typeof params.c === "string" ? params.c : undefined, today);
  if (!decoded.ok) {
    return {
      title: "Item do cenário",
      body: (
        <div className="space-y-3">
          <p className="error">Este link de cenário está inválido.</p>
          <Link href="/simular" className="btn btn-primary">Começar de novo</Link>
        </div>
      ),
    };
  }
  const { scenario } = decoded;
  const index = params.i === undefined ? -1 : Number(params.i);
  const editing = Number.isInteger(index) && index >= 0 && index < scenario.items.length;
  const db = getDb();
  const categories = listCategories(db)
    .filter((c) => c.kind === "despesa")
    .map((c) => ({ id: c.id, name: c.name }));
  // Sem conta do dia a dia o formulário ainda abre (a tela de simulação é que avisa).
  let hasCard = false;
  try {
    hasCard = resolveChoices(db, scenario, today).cards.length > 0;
  } catch {}
  return {
    title: editing ? "Editar item" : "Novo item",
    body: <ItemForm scenario={scenario} index={editing ? index : null} categories={categories} hasCard={hasCard} today={today} />,
  };
}
