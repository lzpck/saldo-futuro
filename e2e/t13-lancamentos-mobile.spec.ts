import { expect, test, type Page } from "@playwright/test";

// A tela de Lançamentos no celular: a linha não pode espremer a descrição, e o aviso de atrasados tem de levar até eles.
const SENHA = "senha-de-teste-123";
const DESC = "Mensalidade da escola de natação do João";

test.use({ viewport: { width: 390, height: 844 } });
test.describe.configure({ mode: "serial" });

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// Roda sozinho ou depois dos outros: cria a senha e a conta só se ainda não existirem.
async function entrar(page: Page) {
  await page.goto("/login");
  if (await page.getByLabel("Nova senha").isVisible()) {
    await page.getByLabel("Nova senha").fill(SENHA);
    await page.getByLabel("Confirmar senha").fill(SENHA);
    await page.getByRole("button", { name: "Criar senha e entrar" }).click();
  } else {
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar" }).click();
  }
  await page.waitForURL((url) => url.pathname === "/");
  const primeira = page.getByRole("link", { name: "Criar primeira conta" });
  if (await primeira.isVisible()) {
    await primeira.click();
    await page.getByLabel("Nome").fill("Conta t13");
    await page.getByLabel("Saldo inicial").fill("1.000,00");
    await page.getByRole("button", { name: "Salvar conta" }).click();
    await expect(page.getByText("Saldo total", { exact: true })).toBeVisible();
  }
}

const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test("a linha mostra a descrição e não sobrepõe o valor a 390 px", async ({ page }) => {
  await entrar(page);
  await page.goto("/lancamentos/novo");
  await page.getByLabel("Valor", { exact: true }).fill("99,90");
  await page.getByLabel("Descrição").fill(DESC);
  await page.getByRole("button", { name: "Adicionar lançamento" }).click();
  await page.waitForURL(/lancamentos\?mes/);

  const row = page.locator("li", { hasText: DESC }).first();
  const title = await row.getByText(DESC, { exact: true }).boundingBox();
  const amount = await row.getByTestId("linha-valor").boundingBox();
  const pill = await row.getByText("Categorizar").boundingBox(); // sem categoria: a etiqueta mais larga da linha
  expect(title && amount && pill).toBeTruthy();
  expect(title!.width).toBeGreaterThan(120);
  expect(overlap(title!, amount!)).toBe(false);
  expect(overlap(pill!, amount!)).toBe(false);
});

test("o aviso de atrasados leva à lista, mesmo vindo de outro mês", async ({ page }) => {
  await entrar(page);
  // Só a transferência escolhe a situação: prevista e com data passada, fica Em atraso.
  await page.goto("/contas/nova");
  await page.getByLabel("Nome").fill("Destino t13");
  await page.getByLabel("Saldo inicial").fill("0,00");
  await page.getByRole("button", { name: "Salvar conta" }).click();
  await page.waitForURL((url) => url.pathname === "/contas");

  const passado = new Date();
  passado.setDate(passado.getDate() - 3);
  await page.goto("/lancamentos/novo");
  await page.getByText("Transferência", { exact: true }).click();
  await page.getByLabel("Valor", { exact: true }).fill("50,00");
  await page.getByLabel("Descrição").fill("Vencida t13");
  // As contas vêm em ordem alfabética: escolher origem e destino à mão evita cair na mesma conta.
  const origem = page.getByLabel("Origem");
  await origem.selectOption(await origem.locator("option:not(:has-text('Destino t13'))").first().getAttribute("value"));
  const destino = page.getByLabel("Destino");
  await destino.selectOption(await destino.locator("option", { hasText: "Destino t13" }).first().getAttribute("value"));
  await page.getByLabel("Data").fill(iso(passado));
  await page.getByText("Vou fazer", { exact: true }).click();
  await page.getByRole("button", { name: "Adicionar lançamento" }).click();
  await page.waitForURL(/lancamentos\?mes/);

  const adiante = new Date();
  adiante.setMonth(adiante.getMonth() + 2, 1);
  await page.goto(`/lancamentos?mes=${iso(adiante).slice(0, 7)}`);
  await page.getByRole("link", { name: /em atraso/ }).first().click();
  await expect(page.locator("li", { hasText: "Vencida t13" }).first()).toBeVisible();
});
