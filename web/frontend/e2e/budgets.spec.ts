import { expect, test } from '@playwright/test'

import { registerNewUser, selectOptionContaining } from './helpers'

test.describe('Бюджеты', () => {
  test('создание, изменение лимита и удаление бюджета', async ({ page }) => {
    await registerNewUser(page)

    await page.goto('/budgets')
    await expect(page.getByRole('heading', { name: 'Бюджеты' })).toBeVisible()
    await expect(page.getByText('Бюджеты не заданы')).toBeVisible()

    // Создание
    await page.getByRole('button', { name: 'Бюджет', exact: true }).click()
    const createDialog = page.getByRole('dialog')
    await expect(createDialog.getByRole('heading', { name: 'Новый бюджет' })).toBeVisible()
    await selectOptionContaining(createDialog.getByLabel('Категория'), 'Продукты')
    await createDialog.getByLabel('Лимит на месяц').fill('50000')
    await createDialog.getByRole('button', { name: 'Создать' }).click()

    await expect(page.getByText('Бюджет создан')).toBeVisible()
    await expect(page.getByText('Продукты').first()).toBeVisible()
    await expect(page.getByText(/50\s?000/).first()).toBeVisible()

    // Изменение лимита: поле открывается без потери копеек
    await page.getByRole('button', { name: 'Изменить лимит' }).click()
    const editDialog = page.getByRole('dialog')
    await expect(editDialog.getByRole('heading', { name: 'Изменить бюджет' })).toBeVisible()
    await expect(editDialog.getByLabel('Лимит на месяц')).toHaveValue('50000')
    await editDialog.getByLabel('Лимит на месяц').fill('65000.50')
    await editDialog.getByRole('button', { name: 'Сохранить' }).click()

    await expect(page.getByText('Лимит обновлён')).toBeVisible()
    await expect(editDialog).toBeHidden()
    await expect(page.getByText(/65\s?000,5/).first()).toBeVisible()

    // Удаление
    await page.getByRole('button', { name: 'Удалить', exact: true }).click()
    const deleteDialog = page.getByRole('dialog')
    await expect(deleteDialog.getByRole('heading', { name: 'Удалить бюджет?' })).toBeVisible()
    await deleteDialog.getByRole('button', { name: 'Удалить' }).click()

    await expect(page.getByText('Бюджет удалён')).toBeVisible()
    await expect(page.getByText('Бюджеты не заданы')).toBeVisible()
  })
})
