import { expect, test } from '@playwright/test'

import { registerNewUser } from './helpers'

test.describe('Аутентификация', () => {
  test('регистрация, выход и повторный вход', async ({ page }) => {
    const user = await registerNewUser(page)

    // После выхода новый пользователь попадает на welcome-экран.
    await page.getByRole('button', { name: 'Выйти' }).click()
    await expect(page).toHaveURL(/\/welcome$/)

    await page.goto('/login')
    await page.getByLabel('Email').fill(user.email)
    await page.getByLabel('Пароль').fill(user.password)
    await page.getByRole('button', { name: 'Войти' }).click()

    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { name: 'Дашборд' })).toBeVisible()
  })

  test('неверный пароль показывает ошибку', async ({ page }) => {
    const user = await registerNewUser(page)

    await page.getByRole('button', { name: 'Выйти' }).click()
    await expect(page).toHaveURL(/\/welcome$/)

    await page.goto('/login')
    await page.getByLabel('Email').fill(user.email)
    await page.getByLabel('Пароль').fill('wrong-password-123')
    await page.getByRole('button', { name: 'Войти' }).click()

    await expect(page.getByText('Неверный email или пароль')).toBeVisible()
    await expect(page).toHaveURL(/\/login$/)
  })
})
