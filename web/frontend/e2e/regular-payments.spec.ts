import { expect, test } from '@playwright/test'

import { createAccount, registerNewUser } from './helpers'

test.describe('Регулярные платежи', () => {
  test('создание, редактирование, пауза, возобновление и удаление', async ({ page }) => {
    await registerNewUser(page)
    await page.goto('/accounts')
    await createAccount(page, 'Основной', '100000')

    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: 'Настройки' })).toBeVisible()
    await expect(page.getByText('Платежей пока нет')).toBeVisible()

    // Создание
    await page.getByRole('button', { name: 'Добавить', exact: true }).click()
    const createDialog = page.getByRole('dialog')
    await expect(
      createDialog.getByRole('heading', { name: 'Новый регулярный платёж' }),
    ).toBeVisible()
    await createDialog.getByLabel('Название').fill('Аренда')
    await createDialog.getByLabel('Сумма', { exact: true }).fill('2500')
    await createDialog.getByLabel('День месяца').fill('15')
    await createDialog.getByRole('button', { name: 'Добавить платёж' }).click()

    await expect(page.getByText('Платёж добавлен')).toBeVisible()
    await expect(createDialog).toBeHidden()
    await expect(page.getByText('Аренда', { exact: true })).toBeVisible()
    await expect(page.getByText(/15-е число/)).toBeVisible()
    await expect(page.getByText(/2\s?500/).first()).toBeVisible()

    // Редактирование: сумма открывается без искажений и сохраняется с копейками
    await page.getByRole('button', { name: 'Редактировать платёж' }).click()
    const editDialog = page.getByRole('dialog')
    await expect(
      editDialog.getByRole('heading', { name: 'Редактировать платёж' }),
    ).toBeVisible()
    await expect(editDialog.getByLabel('Сумма', { exact: true })).toHaveValue('2500')
    await editDialog.getByLabel('Название').fill('Аренда квартиры')
    await editDialog.getByLabel('Сумма', { exact: true }).fill('2750.50')
    await editDialog.getByRole('button', { name: 'Сохранить' }).click()

    await expect(page.getByText('Платёж обновлён')).toBeVisible()
    await expect(editDialog).toBeHidden()
    await expect(page.getByText('Аренда квартиры', { exact: true })).toBeVisible()
    await expect(page.getByText(/2\s?750,5/).first()).toBeVisible()

    // Пауза и возобновление
    await page.getByRole('button', { name: 'Приостановить платёж' }).click()
    await expect(page.getByText('Платёж приостановлен')).toBeVisible()
    await expect(page.getByText('Пауза', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Возобновить платёж' })).toBeVisible()

    await page.getByRole('button', { name: 'Возобновить платёж' }).click()
    await expect(page.getByText('Платёж возобновлён')).toBeVisible()
    await expect(page.getByText('Пауза', { exact: true })).toBeHidden()

    // Удаление с подтверждением
    await page.getByRole('button', { name: 'Удалить платёж' }).click()
    const deleteDialog = page.getByRole('dialog')
    await expect(deleteDialog.getByRole('heading', { name: 'Удалить платёж?' })).toBeVisible()
    await deleteDialog.getByRole('button', { name: 'Удалить' }).click()

    await expect(page.getByText('Платёж удалён')).toBeVisible()
    await expect(page.getByText('Платежей пока нет')).toBeVisible()
  })

  test('в день платежа автоматически создаётся расход ровно один раз', async ({ page }) => {
    const today = new Date()
    test.skip(
      today.getDate() > 28,
      'Сегодня 29–31 число: день регулярного платежа ограничен 1–28 и не может совпасть с сегодня',
    )

    await registerNewUser(page)
    await page.goto('/accounts')
    await createAccount(page, 'Основной', '100000')

    await page.goto('/settings')
    await page.getByRole('button', { name: 'Добавить', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Название').fill('Автосписание')
    await dialog.getByLabel('Сумма', { exact: true }).fill('999')
    await dialog.getByLabel('День месяца').fill(String(today.getDate()))
    await dialog.getByRole('button', { name: 'Добавить платёж' }).click()
    await expect(page.getByText('Платёж добавлен')).toBeVisible()

    await page.goto('/transactions')
    await expect(page.getByRole('heading', { name: 'Операции' })).toBeVisible()
    await expect(page.getByText('Регулярный платёж «Автосписание»')).toBeVisible()
    await expect(page.getByText(/−999/).first()).toBeVisible()

    // Повторный запрос не должен создавать дубль за тот же месяц
    await page.reload()
    await expect(page.getByText('Регулярный платёж «Автосписание»')).toHaveCount(1)
  })
})
