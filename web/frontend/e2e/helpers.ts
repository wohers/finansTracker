import { randomUUID } from 'node:crypto'

import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

export const TEST_PASSWORD = 'strong-pass-2026'

export interface TestUser {
  email: string
  password: string
}

/** Регистрирует нового пользователя через UI и ждёт перехода на страницу счетов. */
export async function registerNewUser(page: Page): Promise<TestUser> {
  const email = `e2e.${Date.now()}.${randomUUID().slice(0, 8)}@example.com`

  await page.goto('/register')
  await expect(page.getByRole('heading', { name: 'Создать аккаунт' })).toBeVisible()

  await page.getByLabel('Имя').fill('Тест')
  await page.getByLabel('Фамилия').fill('Пользователь')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Пароль').fill(TEST_PASSWORD)
  await page.getByRole('button', { name: 'Зарегистрироваться' }).click()

  // После регистрации PublicRoute сразу уводит авторизованного пользователя на дашборд.
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'Дашборд' })).toBeVisible()

  return { email, password: TEST_PASSWORD }
}

/** Создаёт счёт через UI со страницы /accounts. */
export async function createAccount(
  page: Page,
  name = 'Основной счёт',
  initialBalance = '10000',
): Promise<void> {
  await page.getByRole('button', { name: 'Счёт', exact: true }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Новый счёт' })).toBeVisible()
  await dialog.getByLabel('Название').fill(name)
  await dialog.getByLabel('Начальный баланс').fill(initialBalance)
  await dialog.getByRole('button', { name: 'Создать' }).click()

  await expect(page.getByText('Счёт создан')).toBeVisible()
  await expect(dialog).toBeHidden()
  await expect(page.getByText(name)).toBeVisible()
}

/** Выбирает в <select> опцию, текст которой содержит указанную строку. */
export async function selectOptionContaining(select: Locator, text: string): Promise<void> {
  const option = select.locator('option', { hasText: text }).first()
  const value = await option.getAttribute('value')
  if (!value) {
    throw new Error(`В списке нет опции с текстом «${text}»`)
  }
  await select.selectOption(value)
}
