import type { Page } from "@playwright/test";

/**
 * Cria um lançamento Em atraso. Despesa com data passada já nasce efetivada (a situação sai da data),
 * e a recorrência com data passada também. Só a transferência escolhe "Vou fazer": ela vai da Nubank para um
 * Benefício novo (fora do Saldo total), então o atraso pesa na Nubank como uma saída.
 */
export async function lancarAtrasada(page: Page, descricao: string, valor: string, data: string) {
  const destino = `Destino ${Date.now()}`;
  await page.goto("/contas/nova?tipo=beneficio");
  await page.getByLabel("Nome").fill(destino);
  await page.getByLabel("Saldo inicial").fill("0,00");
  await page.getByRole("button", { name: /^Salvar/ }).click();
  await page.waitForURL((u) => u.pathname === "/contas");

  await page.goto("/lancamentos/novo");
  await page.getByText("Transferência", { exact: true }).click();
  await page.getByLabel("Valor", { exact: true }).fill(valor);
  await page.getByLabel("Descrição").fill(descricao);
  const origem = page.getByLabel("Origem");
  await origem.selectOption({ label: "Nubank" });
  await page.getByLabel("Destino").selectOption({ label: destino });
  await page.getByLabel("Data").fill(data);
  await page.getByText("Vou fazer", { exact: true }).click();
  await page.getByRole("button", { name: "Adicionar lançamento" }).click();
  await page.waitForURL(/lancamentos\?mes/);
}
