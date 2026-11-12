"use server";

import { redirect } from "next/navigation";
import { verifySession } from "@/lib/auth/dal";
import { getDb } from "@/lib/db/connection";
import { todayISO } from "@/lib/dates";
import { intField, type FormState } from "@/lib/forms";
import { decodeScenario } from "@/lib/scenario";
import { applyPlan, resolveChoices, suggestPlans, type SuggestResult } from "@/lib/simulation";
import { refreshAll } from "./shared";

/** O Cenário chega como texto da URL e é revalidado aqui: o servidor não confia em nada vindo do cliente. */
function readScenario(raw: unknown) {
  const decoded = decodeScenario(typeof raw === "string" ? raw : undefined, todayISO());
  if (!decoded.ok) throw new Error("Este link de cenário está inválido.");
  return decoded.scenario;
}

/** "Sugerir melhor plano": os 3 melhores Planos, sem aplicar nada. */
export async function suggestPlansAction(raw: string): Promise<SuggestResult | { error: string }> {
  await verifySession();
  try {
    const scenario = readScenario(raw);
    const db = getDb();
    return suggestPlans(db, scenario, resolveChoices(db, scenario, todayISO()));
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Não foi possível simular." };
  }
}

/** "Aplicar": cria os lançamentos reais do Plano, tudo ou nada, e leva ao Resumo. */
export async function applyPlanAction(_: FormState, fd: FormData): Promise<FormState> {
  await verifySession();
  try {
    const scenario = readScenario(fd.get("c"));
    if (scenario.items.length === 0) throw new Error("Adicione ao menos um item.");
    const db = getDb();
    applyPlan(db, scenario, intField(fd, "plan"), resolveChoices(db, scenario, todayISO()).ctx);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Não foi possível aplicar." };
  }
  refreshAll();
  redirect("/");
}
