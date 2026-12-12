import { expect, test } from "@playwright/test";

test("first-run administrator can secure the account and create a staff invitation", async ({ page }) => {
  await page.goto("/");

  await page.locator("#username").fill("admin");
  await page.locator("#password").fill("admin");
  const loginResponsePromise = page.waitForResponse((response) => response.url().endsWith("/api/auth/login") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Войти" }).click();
  const loginResponse = await loginResponsePromise;
  const csrfToken = (await loginResponse.json()).csrfToken as string;

  await expect(page.getByRole("heading", { name: "Создайте свой пароль" })).toBeVisible();
  await page.locator("#current-password").fill("admin");
  await page.locator("#new-password").fill("dispatch-e2e-password");
  await page.locator("#repeat-password").fill("dispatch-e2e-password");
  await page.getByRole("button", { name: "Сохранить пароль" }).click();

  await expect(page.getByRole("heading", { name: "Добро пожаловать, Системный" })).toBeVisible();
  await expect(page.locator(".app-shell")).toHaveClass(/\blight\b/);

  await page.getByRole("button", { name: "Заявки", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Заявки", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Сотрудники" }).click();
  await expect(page.getByRole("heading", { name: "Сотрудники и пользователи" })).toBeVisible();
  await page.getByRole("button", { name: "Добавить сотрудника" }).click();
  await page.getByLabel("Имя").fill("Тест");
  await page.getByLabel("Фамилия").fill("Сотрудник");
  await page.getByRole("button", { name: "Создать и получить приглашение" }).click();

  await expect(page.getByText("Приглашение создано")).toBeVisible();
  await expect(page.getByLabel("Ссылка активации")).toHaveValue(/\/activate\?code=/);

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileNav = page.getByRole("navigation", { name: "Основная навигация" });
  await expect(mobileNav).toBeVisible();
  await mobileNav.getByRole("button", { name: "Заявки" }).click();
  await expect(page.getByRole("heading", { name: "Заявки", exact: true })).toBeVisible();
  await mobileNav.getByRole("button", { name: "Настройки" }).click();
  await expect(page.getByRole("heading", { name: "Настройки системы" })).toBeVisible();

  await mobileNav.getByRole("button", { name: "Профиль" }).click();
  await expect(page.getByRole("heading", { name: "Мой профиль" })).toBeVisible();
  await page.getByLabel("Телефон").fill("test-line");
  await page.getByRole("button", { name: "Сохранить данные" }).click();
  await expect(page.getByText("Личные данные сохранены.")).toBeVisible();

  await page.setViewportSize({ width: 320, height: 740 });
  await mobileNav.getByRole("button", { name: "Заявки" }).click();
  await expect(page.getByRole("heading", { name: "Заявки", exact: true })).toBeVisible();
  const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(documentWidth).toBeLessThanOrEqual(320);

  await page.setViewportSize({ width: 1280, height: 800 });
  const clientResponse = await page.request.post("http://127.0.0.1:18080/api/clients", {
    headers: { "x-csrf-token": csrfToken },
    data: { type: "organization", name: "E2E Service Client" }
  });
  expect(clientResponse.ok()).toBeTruthy();
  const clientId = (await clientResponse.json()).client.id as string;
  const objectResponse = await page.request.post("http://127.0.0.1:18080/api/objects", {
    headers: { "x-csrf-token": csrfToken },
    data: { clientId, name: "E2E Office", address: "Test Avenue 10" }
  });
  expect(objectResponse.ok()).toBeTruthy();
  const objectId = (await objectResponse.json()).object.id as string;
  const responsibleResponse = await page.request.post(`http://127.0.0.1:18080/api/objects/${objectId}/contacts`, {
    headers: { "x-csrf-token": csrfToken },
    data: { fullName: "Иванов Иван Иванович", position: "Главный инженер", phone: "+7 900 000-00-01", isPrimary: true }
  });
  expect(responsibleResponse.ok()).toBeTruthy();
  const contactsResponse = await page.request.get(`http://127.0.0.1:18080/api/objects/${objectId}/contacts`);
  expect(contactsResponse.ok()).toBeTruthy();
  const contacts = (await contactsResponse.json()).contacts as Array<{ id: string; fullName: string; isPrimary: boolean }>;
  expect(contacts).toHaveLength(1);
  expect(contacts[0]).toMatchObject({ fullName: "Иванов Иван Иванович", isPrimary: true });

  await page.getByRole("button", { name: "Клиенты", exact: true }).click();
  await page.locator(".directory-row").filter({ hasText: "E2E Service Client" }).click();
  await expect(page.getByText("Объекты клиента")).toBeVisible();
  await expect(page.getByText("Иванов Иван Иванович")).toBeVisible();

  const ticketCreateResponse = await page.request.post("http://127.0.0.1:18080/api/tickets", {
    headers: { "x-csrf-token": csrfToken },
    data: {
      clientId,
      objectId,
      responsibleContactId: contacts[0].id,
      source: "phone",
      priority: "normal",
      description: "Проверка ответственного в заявке"
    }
  });
  expect(ticketCreateResponse.ok()).toBeTruthy();
  const ticketId = (await ticketCreateResponse.json()).ticket.id as string;
  const ticketDetailResponse = await page.request.get(`http://127.0.0.1:18080/api/tickets/${ticketId}`);
  expect(ticketDetailResponse.ok()).toBeTruthy();
  const ticketDetail = (await ticketDetailResponse.json()).ticket;
  expect(ticketDetail).toMatchObject({
    responsibleContactName: "Иванов Иван Иванович",
    responsibleContactPosition: "Главный инженер",
    responsibleContactPhone: "+7 900 000-00-01"
  });
  const ticketListResponse = await page.request.get("http://127.0.0.1:18080/api/tickets?scope=all");
  expect(ticketListResponse.ok()).toBeTruthy();
  const listedTicket = (await ticketListResponse.json()).tickets.find((ticket: { id: string }) => ticket.id === ticketId);
  expect(listedTicket.responsibleContactName).toBe("Иванов Иван Иванович");

  await page.getByRole("button", { name: "Заявки", exact: true }).click();
  const responsibleTicketRow = page.locator(".ticket-row").filter({ hasText: "Проверка ответственного в заявке" });
  await expect(responsibleTicketRow.getByText("Иванов Иван Иванович")).toBeVisible();

  await page.getByRole("button", { name: "Объекты", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Объекты", exact: true })).toBeVisible();
  const objectCard = page.locator(".object-card").filter({ hasText: "E2E Office" });
  await objectCard.getByRole("button", { name: "Документы" }).click();
  await objectCard.locator('input[type="file"]').setInputFiles({
    name: "object-plan.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\\n1 0 obj\\n<<>>\\nendobj\\n%%EOF")
  });
  await expect(objectCard.getByRole("link", { name: "object-plan.pdf", exact: true })).toBeVisible();

  const brandResponse = await page.request.patch("http://127.0.0.1:18080/api/settings", {
    headers: { "x-csrf-token": csrfToken },
    data: {
      name: "Моя служба",
      tagline: "Техническое обслуживание",
      accentColor: "#2457a6",
      logoDataUrl: null,
      domain: null
    }
  });
  expect(brandResponse.ok()).toBeTruthy();

  await page.getByRole("button", { name: "Сотрудники" }).click();
  await page.getByRole("button", { name: "Добавить сотрудника" }).click();
  await page.getByLabel("Имя").fill("Тест");
  await page.getByLabel("Фамилия").fill("Активация");
  await page.getByRole("button", { name: "Создать и получить приглашение" }).click();
  await expect(page.getByText("Приглашение создано")).toBeVisible();

  const activationUrl = await page.getByLabel("Ссылка активации").inputValue();
  await page.goto(activationUrl);
  await expect(page.locator(".auth-brand strong")).toHaveText("Моя служба");
  await expect(page.locator(".auth-brand span")).toHaveText("Активация аккаунта");
});
