import { expect, test } from "@playwright/test";

test("staff activation screen uses the administrator's branding", async ({ page }) => {
  await page.goto("/");
  await page.locator("#username").fill("admin");
  await page.locator("#password").fill("admin");
  const loginResponsePromise = page.waitForResponse((response) =>
    response.url().endsWith("/api/auth/login") && response.request().method() === "POST"
  );
  await page.getByRole("button", { name: "Войти" }).click();
  const loginResponse = await loginResponsePromise;
  const csrfToken = (await loginResponse.json()).csrfToken as string;

  await page.locator("#current-password").fill("admin");
  await page.locator("#new-password").fill("dispatch-brand-test-password");
  await page.locator("#repeat-password").fill("dispatch-brand-test-password");
  await page.getByRole("button", { name: "Сохранить пароль" }).click();
  await expect(page.getByRole("heading", { name: "Добро пожаловать, Системный" })).toBeVisible();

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
