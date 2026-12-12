import { expect, test } from "@playwright/test";

test("first-run administrator can secure the account and create a staff invitation", async ({ page }) => {
  await page.goto("/");

  await page.locator("#username").fill("admin");
  await page.locator("#password").fill("admin");
  await page.getByRole("button", { name: "Войти" }).click();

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

  await page.setViewportSize({ width: 1280, height: 900 });
  const domain = page.getByLabel("Домен сайта");
  await domain.fill("example.invalid");
  await page.getByRole("button", { name: "Сохранить настройки" }).click();
  await expect(page.getByText("Настройки сохранены.")).toBeVisible();
  await domain.fill("");
  await page.getByRole("button", { name: "Сохранить настройки" }).click();
  await expect(page.getByText("Настройки сохранены.")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Выйти" }).last().click();
  await expect(page.locator("#username")).toBeVisible();


});
