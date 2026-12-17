import { expect, test } from '@playwright/test'

import { registerNewUser } from './helpers'

test.describe('Счета', () => {
  test('создание, переименование, архивация и удаление счёта', async ({ page }) => {
    await registerNewUser(page)

    await page.goto('/accounts')
    await expect(page.getByRole('heading', { name: 'Счета' })).toBeVisible()
    await expect(page.getByText('Счетов пока нет')).toBeVisible()

    await page.getByRole('button', { name: 'Счёт', exact: true }).click()
    const createDialog = page.getByRole('dialog')
    await createDialog.getByLabel('Название').fill('Kaspi Gold')
    await createDialog.getByLabel('Начальный баланс').fill('50000')
    await createDialog.getByRole('button', { name: 'Создать' }).click()

    await expect(page.getByText('Счёт создан')).toBeVisible()
    await expect(page.getByText('Kaspi Gold')).toBeVisible()
    await expect(page.getByText(/50\s?000/).first()).toBeVisible()

    // Переименование
    await page.getByRole('button', { name: 'Переименовать' }).click()
    const renameDialog = page.getByRole('dialog')
    await renameDialog.getByLabel('Название').fill('Kaspi Gold 2')
    await renameDialog.getByRole('button', { name: 'Сохранить' }).click()
    await expect(page.getByText('Счёт переименован')).toBeVisible()
    await expect(page.getByText('Kaspi Gold 2')).toBeVisible()

    // Архивация и возврат из архива
    await page.getByRole('button', { name: 'В архив' }).click()
    await expect(page.getByText('Счёт в архиве. Его баланс больше не входит в общий')).toBeVisible()
    await page.getByText(/Архив · 1/).click()
    await page.getByRole('button', { name: 'Вернуть из архива' }).click()
    await expect(page.getByText('Счёт возвращён из архива')).toBeVisible()

    // Удаление счёта без операций
    await page.getByRole('button', { name: 'Удалить', exact: true }).click()
    const deleteDialog = page.getByRole('dialog')
    await expect(deleteDialog.getByRole('heading', { name: 'Удалить счёт?' })).toBeVisible()
    await deleteDialog.getByRole('button', { name: 'Удалить' }).click()

    await expect(page.getByText('Счёт удалён')).toBeVisible()
    await expect(page.getByText('Счетов пока нет')).toBeVisible()
  })
})
