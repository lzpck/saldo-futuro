"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MoneyInput } from "@/components/money-input";
import { centsToInput, parseBRL } from "@/lib/money";
import {
  ALLOWED,
  MAX_AMOUNT_CENTS,
  MAX_ITEMS,
  defaultCell,
  formsFor,
  scenarioHref,
  scenarioSchema,
  type Allowed,
  type ItemType,
  type Scenario,
  type ScenarioItem,
} from "@/lib/scenario";

const ALLOWED_LABEL: Record<Allowed, string> = { qualquer: "Qualquer", conta: "Só na conta", cartao: "Só no cartão" };

/**
 * Formulário de item do Cenário. Não grava nada: monta o novo Cenário e troca a URL por ele
 * (o modal é a entrada do histórico que se troca, como nos outros formulários).
 */
export function ItemForm({
  scenario,
  index,
  categories,
  hasCard,
  today,
}: {
  scenario: Scenario;
  /** Posição do item que está sendo editado; null = item novo. */
  index: number | null;
  categories: { id: number; name: string }[];
  hasCard: boolean;
  today: string;
}) {
  const router = useRouter();
  const existing = index === null ? undefined : scenario.items[index];
  const [name, setName] = useState(existing?.name ?? "");
  const [type, setType] = useState<ItemType>(existing?.type ?? "unica");
  const [amount, setAmount] = useState(existing ? centsToInput(existing.amountCents) : "");
  const [date, setDate] = useState(existing?.date ?? today);
  const [categoryId, setCategoryId] = useState(existing?.categoryId ?? null);
  const [allow, setAllow] = useState<Allowed>(existing?.allow ?? "qualquer");
  const [until, setUntil] = useState(existing?.until ?? "");
  const [error, setError] = useState<string>();
  const full = index === null && scenario.items.length >= MAX_ITEMS;

  function go(next: Scenario) {
    const parsed = scenarioSchema(today).safeParse(next);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Confira os campos.");
      return;
    }
    router.replace(scenarioHref(next));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = parseBRL(amount);
    if (amountCents === null || amountCents <= 0) return setError("Informe um valor maior que zero.");
    if (amountCents > MAX_AMOUNT_CENTS) return setError("O valor passa do máximo permitido (R$ 100.000.000,00).");
    if (!date) return setError("Informe a data.");
    const item: ScenarioItem = { name: name.trim(), type, amountCents, date, categoryId, allow, until: until || null };

    if (index === null) {
      go({ ...scenario, items: [...scenario.items, item], plans: scenario.plans.map((p) => ({ cells: [...p.cells, defaultCell(item)] })) });
      return;
    }
    const old = scenario.items[index];
    go({
      ...scenario,
      items: scenario.items.map((it, i) => (i === index ? item : it)),
      plans: scenario.plans.map((p) => ({
        cells: p.cells.map((c, i) => {
          if (i !== index) return c;
          // Mensal só paga na conta ou no cartão 1x; a data acompanha o item quando ela ainda era a dele.
          return { pay: formsFor(type).includes(c.pay) ? c.pay : "conta", date: c.date === old.date ? date : c.date };
        }),
      })),
    });
  }

  function remove() {
    if (index === null) return;
    go({
      ...scenario,
      items: scenario.items.filter((_, i) => i !== index),
      plans: scenario.plans.map((p) => ({ cells: p.cells.filter((_, i) => i !== index) })),
    });
  }

  return (
    <form onSubmit={submit} className="card space-y-4" noValidate>
      {full && <p className="error">O cenário já tem {MAX_ITEMS} itens.</p>}
      <div>
        <label htmlFor="item-name" className="label">Nome</label>
        <input id="item-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Presente da Ana" maxLength={80} required autoFocus className="input" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="item-type" className="label">Tipo</label>
          <select id="item-type" value={type} onChange={(e) => setType(e.target.value as ItemType)} className="input">
            <option value="unica">Compra única</option>
            <option value="mensal">Mensal (assinatura)</option>
          </select>
        </div>
        <div>
          <label htmlFor="item-amount" className="label">Valor{type === "mensal" ? " por mês" : ""}</label>
          <MoneyInput id="item-amount" value={amount} onValueChange={setAmount} placeholder="0,00" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="item-date" className="label">Data</label>
          <input id="item-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input" />
        </div>
        <div>
          <label htmlFor="item-category" className="label">Categoria <span className="normal-case">(opcional)</span></label>
          <select id="item-category" value={categoryId ?? ""} onChange={(e) => setCategoryId(e.target.value === "" ? null : Number(e.target.value))} className="input">
            <option value="">Sem categoria</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
      </div>
      <fieldset className="space-y-3 rounded-lg border border-outline-variant/30 p-3">
        <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">Travas do “Sugerir” (opcional)</legend>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="item-allow" className="label">Forma permitida</label>
            <select id="item-allow" value={allow} onChange={(e) => setAllow(e.target.value as Allowed)} className="input" disabled={!hasCard && allow === "qualquer"}>
              {ALLOWED.filter((a) => hasCard || a !== "cartao").map((a) => (
                <option key={a} value={a}>{ALLOWED_LABEL[a]}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="item-until" className="label">Até a data</label>
            <input id="item-until" type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="input" />
          </div>
        </div>
        <p className="text-xs text-on-surface-variant">As travas só limitam o que o “Sugerir” procura; não mudam os Planos que você montou.</p>
      </fieldset>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={full} className="btn btn-primary">{index === null ? "Adicionar item" : "Salvar item"}</button>
        {index !== null && (
          <button type="button" onClick={remove} className="btn btn-danger">Remover item</button>
        )}
        <Link href={scenarioHref(scenario)} className="btn btn-ghost ml-auto">Cancelar</Link>
      </div>
    </form>
  );
}
