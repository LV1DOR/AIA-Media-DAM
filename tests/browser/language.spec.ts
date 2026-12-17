import { test, expect } from "@playwright/test";
const fixture = "http://127.0.0.1:4522";
test.beforeEach(async ({ request }) => {
  await request.post(fixture + "/__qa/config", {
    data: {
      count: 1000,
      role: "admin",
      signedIn: true,
      libraryAccess: true,
      error: false,
      broken: false,
      delay: 0,
      publicDelay: 0,
      publicSeconds: null,
    },
  });
});

test("Portuguese workspace persists language, keeps draft and data, and places control beside theme", async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page
    .getByRole("combobox", { name: "Language / Idioma" })
    .selectOption("pt-PT");
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
  await expect(
    page.getByRole("heading", { name: "Biblioteca de conteúdos", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Lixo", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "A aguardar aprovação", exact: true }),
  ).toBeVisible();
  const languageBox = (await page
    .locator(".aia-header .language-switcher")
    .boundingBox())!;
  const themeBox = (await page
    .getByRole("button", { name: "Ativar modo escuro", exact: true })
    .boundingBox())!;
  expect(Math.abs(languageBox.y - themeBox.y)).toBeLessThan(20);
  expect(themeBox.x - languageBox.x - languageBox.width).toBeLessThan(25);
  const assetTitle = await page
    .locator(".gallery-card-open")
    .first()
    .getAttribute("aria-label");
  await page.getByRole("button", { name: "Coleções", exact: true }).click();
  await page.getByRole("button", { name: "Nova coleção", exact: true }).click();
  await page
    .getByLabel("Nome da coleção", { exact: true })
    .fill("Archive - projeto privado");
  const otherTab = await context.newPage();
  await otherTab.goto("/");
  await otherTab
    .getByRole("combobox", { name: "Language / Idioma" })
    .selectOption("en-GB");
  await expect(page.getByLabel("Collection name", { exact: true })).toHaveValue(
    "Archive - projeto privado",
  );
  await otherTab.close();
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Language / Idioma" })
    .selectOption("pt-PT");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
  await expect(page.locator(".gallery-card-open").first()).toHaveAttribute(
    "aria-label",
    assetTitle!,
  );
  await page.getByRole("button", { name: "Lixo", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Lixo", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Transferências", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Transferências", exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: ".local/portuguese/mobile-pt.png" });
  expect(errors).toEqual([]);
});

test("Both Portuguese sign-in flows recover passwords and keep recipient access anonymous", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const port of [3210, 3211]) {
    await request.post(fixture + "/__qa/config", { data: { signedIn: false } });
    await page.goto("http://127.0.0.1:" + port);
    await page
      .getByRole("combobox", { name: "Language / Idioma" })
      .selectOption("pt-PT");
    await page
      .getByRole("button", {
        name: "Esqueceu-se da palavra-passe?",
        exact: true,
      })
      .click();
    await page
      .getByLabel("Nome de utilizador", { exact: true })
      .fill("synthetic");
    await page
      .getByRole("button", {
        name: "Continuar para a autenticação",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Confirmar o código de autenticação",
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByRole("textbox", { name: "Código de utilização única", exact: true })
      .pressSequentially("123456");
    await expect(
      page.getByRole("heading", {
        name: "Escolha uma nova palavra-passe",
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByLabel("Nova palavra-passe", { exact: true })
      .fill("Synthetic-portugal-password2!");
    await page
      .getByLabel("Confirmar nova palavra-passe", { exact: true })
      .fill("Synthetic-portugal-password2!");
    await expect(
      page.getByRole("button", { name: "Mostrar palavra-passe", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Guardar nova palavra-passe", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Palavra-passe atualizada",
        exact: true,
      }),
    ).toBeVisible();
    const shared = await request.post(fixture + "/api/transfers", {
      data: { title: "Archive - original title", resourceIds: [1, 2], days: 7 },
    });
    const transfer = (await shared.json()).transfer;
    await page.goto("http://127.0.0.1:" + port + "/t/" + transfer.id);
    await expect(
      page.getByRole("button", { name: /Descarregar tudo/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Descarregar", exact: true }).first(),
    ).toBeVisible();
    await expect(
      page.getByText("TEMPO RESTANTE", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Iniciar sessão", exact: true }),
    ).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
