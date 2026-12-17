import { expect, test } from '@playwright/test'

import { createAccount, registerNewUser, selectOptionContaining } from './helpers'

test.describe('Операции', () => {
  test('создание и удаление расхода отражается в списке и на дашборде', async ({ page }) => {
    await registerNewUser(page)
    await page.goto('/accounts')
    await createAccount(page, 'Основной счёт', '10000')

    await page.goto('/transactions')
    await expect(page.getByRole('heading', { name: 'Операции' })).toBeVisible()

    await page.getByRole('button', { name: 'Операция', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Новая операция' })).toBeVisible()

    await dialog.getByLabel(/^Сумма/).fill('1500')
    await selectOptionContaining(dialog.getByLabel('Счёт'), 'Основной счёт')
    await selectOptionContaining(dialog.getByLabel('Категория'), 'Продукты')
    await dialog.getByLabel('Комментарий').fill('Обед')

    await dialog.getByRole('button', { name: /Добавить расход/ }).click()

    await expect(page.getByText('Расход добавлен')).toBeVisible()
    await expect(dialog).toBeHidden()
    await expect(page.getByText('Обед')).toBeVisible()
    await expect(page.getByText(/−1\s?500/)).toBeVisible()

    // Дашборд учитывает созданный расход
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Дашборд' })).toBeVisible()
    await expect(page.getByText('Расходы за месяц')).toBeVisible()
    await expect(page.getByText(/1\s?500/).first()).toBeVisible()

    // Удаление операции с подтверждением
    await page.goto('/transactions')
    await expect(page.getByText('Обед')).toBeVisible()
    page.once('dialog', (confirmDialog) => confirmDialog.accept())
    await page.getByRole('button', { name: 'Удалить операцию' }).click()

    await expect(page.getByText('Операция удалена')).toBeVisible()
    await expect(page.getByText('Обед')).toBeHidden()
  })
})
