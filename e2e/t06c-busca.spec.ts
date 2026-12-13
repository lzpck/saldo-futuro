import { expect, test, type Page } from "@playwright/test";

// Continua do estado das fatias anteriores. Usa descrições com "t06c" para não depender do que os outros specs lançaram.
const SENHA = "senha-de-teste-123";

test.describe.configure({ mode: "serial" });

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const HOJE = iso(new Date());

async function entrar(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((url) => url.pathname === "/");
}

async function lancar(page: Page, o: { descricao: string; valor: string; receita?: boolean }) {
  await page.goto("/lancamentos/novo");
  if (o.receita) await page.getByText("Receita", { exact: true }).click();
  await page.getByLabel("Valor").fill(o.valor);
  await page.getByLabel("Descrição").fill(o.descricao);
  await page.getByLabel("Data").fill(HOJE);
  await page.getByRole("button", { name: "Adicionar lançamento" }).click();
  await page.waitForURL(/lancamentos\?/);
}

const buscar = async (page: Page, query: string) => {
  await page.goto(`/lancamentos?${query}`);
};
const linhas = (page: Page) => page.locator("li", { hasText: "t06c" });

test("busca ignora maiúsculas e acentos", async ({ page }) => {
  await entrar(page);
  await lancar(page, { descricao: "Café t06c", valor: "12,50" });
  await lancar(page, { descricao: "CAFÉ grande t06c", valor: "30,00" });
  await lancar(page, { descricao: "Salário t06c", valor: "5.000,00", receita: true });

  await buscar(page, "q=cafe");
  await expect(linhas(page)).toHaveCount(2);
  await buscar(page, "q=CAF%C3%89");
  await expect(linhas(page)).toHaveCount(2);

  // "Todos os meses" abre a lista plana com totais; sem isso a busca só estreita o mês aberto.
  await buscar(page, "q=t06c&tudo=1");
  await expect(page.getByLabel("Totais da busca")).toContainText("R$ 5.000,00");
  await expect(page.getByLabel("Totais da busca")).toContainText("R$ 42,50");
  // Resultados da busca não mostram saldo por dia.
  await expect(page.getByText("Saldo", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("separator")).toHaveCount(0);
});

test("filtros isolados e combinados", async ({ page }) => {
  await entrar(page);
  await buscar(page, "q=t06c&tipo=receita");
  await expect(linhas(page)).toHaveCount(1);
  await expect(linhas(page)).toContainText("Salário t06c");

  await buscar(page, "q=t06c&min=20,00&max=100,00");
  await expect(linhas(page)).toHaveCount(1);
  await expect(linhas(page)).toContainText("CAFÉ grande t06c");

  await buscar(page, `q=t06c&de=${HOJE}&ate=${HOJE}&tipo=despesa&situacao=efetivado`);
  await expect(linhas(page)).toHaveCount(2);

  await buscar(page, "q=t06c&situacao=atrasado&tudo=1");
  await expect(linhas(page)).toHaveCount(0);
  await expect(page.getByText("Nenhum lançamento encontrado.")).toBeVisible();
});

test("o texto estreita o mês aberto, mostra o filtro aplicado e não solta os outros ao buscar", async ({ page }) => {
  await entrar(page);
  await buscar(page, "tipo=despesa");
  await page.getByLabel("Buscar na descrição").fill("cafe");
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  // Continua na visão do mês (com o seletor de mês) e o tipo escolhido antes sobrevive à busca.
  await expect(page).toHaveURL(/tipo=despesa/);
  await expect(page).toHaveURL(/q=cafe/);
  await expect(page.getByRole("link", { name: "Mês anterior" })).toBeVisible();
  await expect(page.getByLabel("Totais da busca")).toHaveCount(0);
  await expect(linhas(page)).toHaveCount(2);
  // Cada filtro aplicado aparece e sai com um toque.
  await expect(page.getByRole("link", { name: "Remover filtro: Só despesas" })).toBeVisible();
  await page.getByRole("link", { name: "Remover filtro: Busca “cafe”" }).click();
  await expect(page).not.toHaveURL(/q=cafe/);
  await expect(page).toHaveURL(/tipo=despesa/);
});

test("o filtro de conta lista também Benefício, e filtrar por ele mostra só os lançamentos dele", async ({ page }) => {
  await entrar(page);
  await page.goto("/contas/nova?tipo=beneficio");
  await page.getByLabel("Nome").fill("Wiipo t06c");
  await page.getByLabel("Saldo inicial").fill("500,00");
  await page.getByRole("button", { name: /^Salvar/ }).click();
  await page.waitForURL((u) => u.pathname === "/contas");

  await page.goto("/lancamentos/novo");
  await page.getByLabel("Pago com").selectOption({ label: "Wiipo t06c" });
  await page.getByLabel("Valor").fill("45,00");
  await page.getByLabel("Descrição").fill("Almoço wiipo t06c");
  await page.getByLabel("Data").fill(HOJE);
  await page.getByRole("button", { name: "Adicionar lançamento" }).click();
  await page.waitForURL(/lancamentos\?/);

  await page.goto("/lancamentos");
  await page.waitForLoadState("networkidle"); // sem hidratar, o <details> pode fechar de novo
  await page.getByText("Conta e categoria").click();
  await page.getByRole("link", { name: "Wiipo t06c", exact: true }).click();
  await expect(page.getByRole("link", { name: "Remover filtro: Conta Wiipo t06c" })).toBeVisible();
  await expect(page.locator("li", { hasText: "Almoço wiipo t06c" })).toHaveCount(1);
  await expect(page.locator("li", { hasText: "Café t06c" })).toHaveCount(0);
});

test("filtrar por um cartão não quebra a tela: gráfico, fluxo e lista aparecem", async ({ page }) => {
  await entrar(page);
  await page.goto("/contas/nova?tipo=cartao");
  await page.getByLabel("Nome").fill("Cartão t06c");
  await page.getByLabel("Fecha no dia").fill("10");
  await page.getByLabel("Vence no dia").fill("20");
  await page.getByLabel("Paga a fatura com").selectOption({ label: "Nubank" });
  await page.getByLabel("Limite").fill("1.000,00");
  await page.getByRole("button", { name: "Salvar cartão" }).click();
  await page.waitForURL((u) => u.pathname === "/contas");

  await page.goto("/lancamentos");
  await page.waitForLoadState("networkidle");
  await page.getByText("Conta e categoria").click();
  await page.getByRole("link", { name: "Cartão t06c", exact: true }).click();
  await expect(page.getByRole("link", { name: "Remover filtro: Conta Cartão t06c" })).toBeVisible();
  await expect(page.getByLabel("Fluxo do mês")).toBeVisible();
  await expect(page.locator("figure svg")).toBeVisible();
  await expect(page.getByText(/Application error|Unhandled/)).toHaveCount(0);
});

test("período invertido é corrigido com aviso", async ({ page }) => {
  await entrar(page);
  await buscar(page, `q=t06c&de=2099-01-01&ate=${HOJE}`);
  await expect(page.getByText("As datas estavam invertidas")).toBeVisible();
  await expect(linhas(page).first()).toBeVisible();
});

test("categoria pai traz as subcategorias", async ({ page }) => {
  await entrar(page);
  await page.goto("/categorias/nova");
  await page.getByLabel("Nome").fill("Pai t06c");
  await page.getByRole("button", { name: "Salvar categoria" }).click();
  await page.goto("/categorias/nova");
  await page.getByLabel("Nome").fill("Filha t06c");
  await page.getByLabel("Subcategoria de").selectOption({ label: "📦 Pai t06c" });
  await page.getByRole("button", { name: "Salvar categoria" }).click();

  await page.goto("/lancamentos/novo");
  await page.getByLabel("Valor").fill("9,99");
  await page.getByLabel("Descrição").fill("Gasto da filha t06c");
  await page.getByLabel("Data").fill(HOJE);
  await page.getByLabel("Categoria").selectOption({ label: "Filha t06c" });
  await page.getByRole("button", { name: "Adicionar lançamento" }).click();
  await page.waitForURL(/lancamentos\?/);

  await page.goto("/lancamentos");
  // O filtro por categoria é o chip das mais usadas do mês, dentro de "Conta e categoria" (recolhido por padrão).
  await page.waitForLoadState("networkidle"); // sem hidratar, o <details> pode fechar de novo
  await page.getByText("Conta e categoria").click();
  await page.getByRole("link", { name: "Filha t06c", exact: true }).click();
  await expect(page.getByRole("link", { name: "Remover filtro: Categoria Filha t06c" })).toBeVisible();
  await expect(page.getByText("Gasto da filha t06c")).toBeVisible();
});

test("pagina de 50 em 50, o estado vai na URL e Limpar volta ao padrão", async ({ page }) => {
  await entrar(page);
  await page.goto("/lancamentos/novo?repeat=parcelado");
  await page.getByLabel("Valor de cada parcela").fill("7,77");
  await page.getByLabel("Descrição").fill("Parcelão t06c");
  await page.getByLabel("Nº de parcelas").fill("60");
  await page.getByLabel("Vencimento da 1ª parcela").fill(HOJE);
  await page.getByRole("button", { name: "Criar compra parcelada" }).click();
  await page.waitForURL(/lancamentos\?mes/);

  await buscar(page, "q=parcelão+t06c&ate=2040-12-31");
  await expect(page.getByText("60 resultados")).toBeVisible();
  await expect(linhas(page)).toHaveCount(50);
  await expect(page.getByText("Página 1 de 2")).toBeVisible();

  await page.getByRole("link", { name: "Próxima" }).click();
  await expect(page).toHaveURL(/pagina=2/);
  await expect(linhas(page)).toHaveCount(10);

  // Recarregar preserva busca e página.
  await page.reload();
  await expect(page.getByText("Página 2 de 2")).toBeVisible();
  // Com filtros avançados ativos o painel já abre expandido; a busca fica sempre à vista.
  await expect(page.getByLabel("Buscar na descrição")).toHaveValue("parcelão t06c");

  await page.getByRole("link", { name: "Limpar filtros" }).click();
  await expect(page).toHaveURL(/\/lancamentos$/);
  await expect(page.getByRole("link", { name: "Mês anterior" })).toBeVisible();
  await expect(page.getByLabel("Totais da busca")).toHaveCount(0);

  // Sem previstos, as parcelas futuras somem (só a de hoje, efetivada ou não, pode restar).
  await buscar(page, "q=parcelão+t06c&ate=2040-12-31&previstos=0");
  await expect(linhas(page).count()).resolves.toBeLessThanOrEqual(1);
});

test("a visão do mês continua com busca e, no celular, sem rolagem horizontal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await entrar(page);
  await page.goto("/lancamentos");
  await expect(page.getByRole("link", { name: "Mês anterior" })).toBeVisible();
  await expect(page.getByLabel("Buscar na descrição")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
