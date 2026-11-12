import { expect, test, type Page } from "@playwright/test";

// Continua do estado das fatias anteriores (conta Nubank com saldo e Salário). Roda por último: o "Aplicar" grava lançamentos.
const SENHA = "senha-de-teste-123";
const CARTAO = "Cartão t12";

test.describe.configure({ mode: "serial" });

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const diasDepois = (n: number) => iso(new Date(Date.now() + n * 86_400_000));

async function entrar(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((url) => url.pathname === "/");
}

/** Cenário na URL, no formato que a tela grava (`?c=JSON`): dois Planos, tudo na conta. */
function link(items: { name: string; amountCents: number; date: string; type?: "unica" | "mensal" }[], cells?: { pay: string; date: string }[][]) {
  const full = items.map((i) => ({ name: i.name, type: i.type ?? "unica", amountCents: i.amountCents, date: i.date, categoryId: null, allow: "qualquer", until: null }));
  const plan = (n: number) => ({ cells: cells?.[n] ?? full.map((i) => ({ pay: "conta", date: i.date })) });
  return `/simular?${new URLSearchParams({ c: JSON.stringify({ accountId: null, cardId: null, items: full, plans: [plan(0), plan(1)] }) })}`;
}

const tabela = (page: Page) => page.getByRole("region", { name: "Comparação de planos" }).first();

test("estado vazio, adicionar itens num modal e ver a comparação", async ({ page }) => {
  await entrar(page);
  await page.goto("/contas/nova?tipo=cartao");
  await page.getByLabel("Nome").fill(CARTAO);
  await page.getByLabel("Fecha no dia").fill("10");
  await page.getByLabel("Vence no dia").fill("20");
  await page.getByLabel("Paga a fatura com").selectOption({ label: "Nubank" });
  await page.getByRole("button", { name: "Salvar cartão" }).click();
  await page.waitForURL((u) => u.pathname === "/contas");

  // Do Resumo ao simulador pelo botão do cabeçalho.
  await page.goto("/");
  await page.getByRole("link", { name: "Simular compra" }).click();
  await expect(page).toHaveURL(/\/simular$/);
  await expect(page.getByText("Adicione o que você pensa em comprar")).toBeVisible();

  await page.getByRole("link", { name: "Item", exact: true }).click();
  const dialogo = page.getByRole("dialog", { name: "Novo item" });
  await expect(dialogo).toBeVisible();
  await dialogo.getByLabel("Nome").fill("Presente t12");
  await dialogo.getByLabel("Valor").fill("300,00");
  await dialogo.getByLabel("Data", { exact: true }).fill(iso(new Date()));
  await dialogo.getByRole("button", { name: "Adicionar item" }).click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/simular\?c=/);
  const t = tabela(page);
  await expect(t.getByRole("row", { name: /Menor saldo/ })).toBeVisible();
  await expect(t.getByRole("columnheader", { name: /Sem compra/ })).toBeVisible();
  await expect(t.getByRole("columnheader", { name: /Plano A/ })).toBeVisible();
  await expect(t.getByRole("columnheader", { name: /Plano B/ })).toBeVisible();

  // O item mensal entra pelo mesmo modal.
  await page.getByRole("link", { name: "Item", exact: true }).click();
  const outro = page.getByRole("dialog", { name: "Novo item" });
  await outro.getByLabel("Nome").fill("Alura t12");
  await outro.getByLabel("Tipo").selectOption("mensal");
  await outro.getByLabel("Valor por mês").fill("89,00");
  await outro.getByLabel("Data", { exact: true }).fill(diasDepois(5));
  await outro.getByRole("button", { name: "Adicionar item" }).click();
  await expect(tabela(page).getByRole("link", { name: "Alura t12" })).toBeVisible();
  await expect(tabela(page).getByRole("link", { name: "Presente t12" })).toBeVisible();
});

test("trocar a forma de pagar de uma célula recalcula só aquela coluna", async ({ page }) => {
  await entrar(page);
  await page.goto(link([{ name: "Presente t12", amountCents: 300_000, date: iso(new Date()) }]));
  const t = tabela(page);
  const linhaMenor = t.getByRole("row", { name: /Menor saldo/ });
  const antes = await linhaMenor.innerText();
  // Tudo na conta: nenhuma fatura para mostrar.
  await expect(t.getByText(`Faturas de ${CARTAO}`)).toHaveCount(0);

  await t.getByRole("button", { name: "Forma de pagar de Presente t12 no Plano B" }).click();
  await page.getByRole("combobox", { name: "Forma de pagar", exact: true }).selectOption("c3");
  await page.getByRole("button", { name: "OK" }).click();

  await expect(t.getByRole("button", { name: "Forma de pagar de Presente t12 no Plano B" })).toContainText("Cartão 3x");
  await expect(t.getByRole("button", { name: "Forma de pagar de Presente t12 no Plano A" })).toContainText("Conta");
  await expect(linhaMenor).not.toHaveText(antes);

  // Com o Plano B no cartão em 3x, o bloco mostra as faturas que ele muda, com o vencimento.
  await expect(t.getByText(`Faturas de ${CARTAO}`)).toBeVisible();
  const faturas = t.getByRole("row", { name: /^Fatura \d\d\/\d\d vence 20\/\d\d/ });
  await expect(faturas).toHaveCount(3);
  await expect(faturas.first()).toContainText("+R$ 1.000,00");
});

test("assinatura no cartão se chama só 'Cartão', sem 1x", async ({ page }) => {
  await entrar(page);
  await page.goto(link([{ name: "Alura t12", amountCents: 8_900, date: iso(new Date()), type: "mensal" }]));
  await tabela(page).getByRole("button", { name: "Forma de pagar de Alura t12 no Plano A" }).click();
  const opcoes = await page.getByRole("combobox", { name: "Forma de pagar", exact: true }).locator("option").allInnerTexts();
  expect(opcoes).toEqual(["Conta", "Cartão"]);
});

test("Sugerir mostra os melhores planos e 'Usar como Plano' acrescenta uma coluna", async ({ page }) => {
  await entrar(page);
  await page.goto(link([{ name: "Presente t12", amountCents: 300_000, date: iso(new Date()) }]));
  await page.getByRole("button", { name: "Sugerir melhor plano" }).click();
  const painel = page.getByRole("region", { name: "Melhores planos sugeridos" });
  await expect(painel.getByText("Sugestão 1")).toBeVisible();
  await expect(painel).toContainText("compromissos que vencem depois dos 6 meses");

  await painel.getByRole("button", { name: "Usar como Plano" }).first().click();
  await expect(tabela(page).getByRole("columnheader", { name: /Plano C/ })).toBeVisible();
});

test("link inválido e link com datas no passado", async ({ page }) => {
  await entrar(page);
  await page.goto("/simular?c=isto-nao-e-json");
  await expect(page.getByText("Este link de cenário está inválido")).toBeVisible();
  await page.getByRole("link", { name: "Começar de novo" }).click();
  await expect(page.getByText("Adicione o que você pensa em comprar")).toBeVisible();

  await page.goto(link([{ name: "Antigo", amountCents: 10_000, date: diasDepois(-5) }]));
  await expect(page.getByText("Há datas no passado: o resultado considera hoje.")).toBeVisible();
});

test("em 390 px a página não rola para os lados e o Plano abre com 'Como pagar'", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page);
  await page.goto(link([{ name: "Presente t12", amountCents: 300_000, date: iso(new Date()) }, { name: "Alura t12", amountCents: 8_900, date: diasDepois(5), type: "mensal" }]));
  const mobile = page.getByRole("region", { name: "Comparação de planos" }).last();
  await expect(mobile.getByText("Sem compra", { exact: true })).toBeVisible();
  await mobile.locator("summary").first().click();
  await expect(mobile.getByRole("button", { name: "Forma de pagar de Presente t12 no Plano A" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

test("acessibilidade: tabela semântica, controles rotulados e alvos de 44 px", async ({ page }) => {
  await entrar(page);
  await page.goto(link([{ name: "Presente t12", amountCents: 300_000, date: iso(new Date()) }]));
  const t = tabela(page);
  await expect(t.locator("table")).toHaveCount(1);
  expect(await t.locator("th[scope]").count()).toBeGreaterThan(3);
  await expect(t.getByRole("button", { name: "Aplicar Plano A" })).toBeVisible();
  await expect(t.getByRole("button", { name: "Remover Plano B" })).toBeVisible();
  const botao = t.getByRole("button", { name: "Forma de pagar de Presente t12 no Plano A" });
  expect((await botao.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // Resultados anunciados quando recalculam.
  await expect(t.locator("[aria-live=polite]")).not.toHaveCount(0);
});

test("Aplicar cria os lançamentos reais e leva ao Resumo", async ({ page }) => {
  await entrar(page);
  await page.goto(link([{ name: "Presente aplicado t12", amountCents: 12_345, date: iso(new Date()) }]));
  await tabela(page).getByRole("button", { name: "Aplicar Plano A" }).click();
  const dialogo = page.getByRole("dialog", { name: "Aplicar Plano A" });
  await expect(dialogo).toContainText("1 item ficará sem categoria");
  await dialogo.getByRole("button", { name: "Aplicar", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/");

  await page.goto("/lancamentos");
  const linha = page.locator("li", { hasText: "Presente aplicado t12" });
  await expect(linha).toHaveCount(1);
  await expect(linha).toContainText("R$ 123,45");
});
