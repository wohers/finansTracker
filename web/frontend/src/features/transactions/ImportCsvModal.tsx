import { useMemo, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'

import {
  useAccounts,
  useCategories,
  useCurrencies,
  useImportTransactions,
  usePreviewTransactionsImport,
} from '@/shared/api/queries'
import type {
  Account,
  AccountType,
  Category,
  CsvImportMapping,
  CsvImportPreview,
  CsvImportResult,
  Currency,
} from '@/shared/api/types'
import { cn } from '@/shared/lib/cn'
import { formatFullDate, formatNumber } from '@/shared/lib/format'
import { Button } from '@/shared/ui/Button'
import { Icon } from '@/shared/ui/Icon'
import { Modal } from '@/shared/ui/Modal'
import { Select } from '@/shared/ui/Select'
import { toast } from '@/shared/ui/toastStore'

const MAX_FILE_SIZE = 5 * 1024 * 1024

const accountTypes: Array<{ value: AccountType; label: string }> = [
  { value: 'card', label: 'Карта' },
  { value: 'bank', label: 'Банковский счёт' },
  { value: 'cash', label: 'Наличные' },
  { value: 'savings', label: 'Накопления' },
  { value: 'credit', label: 'Кредитная карта' },
  { value: 'crypto', label: 'Крипто' },
]

const columnLabels: Record<string, string> = {
  date: 'дата',
  kind: 'тип',
  category: 'категория',
  account: 'счёт',
  amount: 'сумма',
  income_amount: 'доход',
  expense_amount: 'расход',
  currency: 'валюта',
  payee: 'получатель',
  note: 'комментарий',
}

const delimiterLabels: Record<string, string> = {
  ',': 'запятая',
  ';': 'точка с запятой',
  '\t': 'табуляция',
}

interface ImportCsvModalProps {
  onClose: () => void
}

export function ImportCsvModal({ onClose }: ImportCsvModalProps) {
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<CsvImportPreview | null>(null)
  const [previewVersion, setPreviewVersion] = useState(0)
  const [result, setResult] = useState<CsvImportResult | null>(null)
  const [dragging, setDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const accountsQuery = useAccounts()
  const categoriesQuery = useCategories()
  const currenciesQuery = useCurrencies()
  const previewMutation = usePreviewTransactionsImport()
  const importMutation = useImportTransactions()

  const referenceLoading =
    accountsQuery.isPending || categoriesQuery.isPending || currenciesQuery.isPending

  const resetFile = () => {
    setFile(null)
    setPreview(null)
    setResult(null)
    setDragging(false)
    previewMutation.reset()
    importMutation.reset()
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const loadFile = (nextFile: File | null) => {
    if (!nextFile) {
      return
    }
    if (nextFile.size > MAX_FILE_SIZE) {
      toast('Файл слишком большой: максимум 5 МБ', 'error')
      return
    }

    setFile(nextFile)
    setPreview(null)
    setResult(null)
    previewMutation.mutate(nextFile, {
      onSuccess: (data) => {
        setPreview(data)
        setPreviewVersion((value) => value + 1)
      },
      onError: (error) => {
        toast(error.message, 'error')
      },
    })
  }

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    loadFile(event.target.files?.[0] ?? null)
    event.target.value = ''
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    loadFile(event.dataTransfer.files?.[0] ?? null)
  }

  const handleImport = (mapping: CsvImportMapping) => {
    if (!file) {
      return
    }
    importMutation.mutate(
      { file, mapping },
      {
        onSuccess: (data) => {
          setResult(data)
          toast(
            data.created > 0
              ? `Импортировано операций: ${data.created}`
              : 'Операции не импортированы',
            data.created > 0 ? 'success' : 'error',
          )
        },
        onError: (error) => {
          toast(error.message, 'error')
        },
      },
    )
  }

  const handleClose = () => {
    if (importMutation.isPending) {
      return
    }
    onClose()
  }

  const title = result
    ? 'Импорт завершён'
    : preview
      ? 'Сопоставьте счета и категории'
      : 'Импорт из CSV'
  const description = result
    ? `Файл «${file?.name ?? preview?.filename ?? 'import.csv'}» обработан`
    : preview
      ? `Файл «${preview.filename}»: ${preview.valid_rows} из ${preview.total_rows} строк готовы к импорту`
      : 'Загрузите выписку банка или CSV из другого трекера'

  return (
    <Modal
      open
      wide
      onClose={handleClose}
      title={title}
      description={description}
    >
      {result ? (
        <ImportResultStep
          result={result}
          onDone={onClose}
          onRestart={resetFile}
        />
      ) : preview && referenceLoading ? (
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <span className="size-5 animate-spin rounded-full border-[1.5px] border-muted border-t-transparent" />
          <p className="text-[13px] text-muted">Загружаем счета и категории…</p>
        </div>
      ) : preview ? (
        <ImportReview
          key={previewVersion}
          preview={preview}
          accounts={accountsQuery.data ?? []}
          categories={categoriesQuery.data ?? []}
          currencies={currenciesQuery.data ?? []}
          isPending={importMutation.isPending}
          importError={importMutation.error?.message ?? null}
          onConfirm={handleImport}
          onRestart={resetFile}
        />
      ) : previewMutation.isPending ? (
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <span className="size-5 animate-spin rounded-full border-[1.5px] border-muted border-t-transparent" />
          <p className="text-[13px] text-muted">
            Разбираем файл «{file?.name ?? 'import.csv'}»…
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div
            onDragOver={(event) => {
              event.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={cn(
              'flex flex-col items-center gap-3 rounded-[10px] border border-dashed px-4 py-8 text-center transition-colors duration-200',
              dragging
                ? 'border-accent bg-accent/[0.08]'
                : 'border-line-strong bg-canvas',
            )}
          >
            <span className="flex size-10 items-center justify-center rounded-[8px] border border-line bg-elevated text-muted">
              <Icon name="upload" size={18} />
            </span>
            <div>
              <p className="text-[13px] font-medium text-fg">
                Перетащите CSV-файл сюда
              </p>
              <p className="mt-1 text-xs text-subtle">
                или выберите файл на устройстве — до 5 МБ
              </p>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              className="sr-only"
              onChange={handleInputChange}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              Выбрать файл
            </Button>
          </div>

          <div className="rounded-[8px] border border-line bg-canvas px-3 py-2.5 text-xs leading-relaxed text-muted">
            Подойдут выписки банков и экспорт из других трекеров. Разделитель
            колонок (запятая, точка с запятой, табуляция) определяется
            автоматически, кодировки UTF-8 и Windows-1251 поддерживаются. Нужны
            как минимум колонки с датой и суммой. Переводы между счетами при
            импорте пропускаются.
          </div>

          <div className="flex justify-end">
            <Button type="button" variant="secondary" onClick={onClose}>
              Отмена
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

interface AccountDraft {
  action: 'existing' | 'create' | 'skip'
  accountId: string
  type: AccountType
  currencyCode: string
}

interface CategoryDraft {
  action: 'existing' | 'create' | 'skip'
  categoryId: string
}

interface ImportReviewProps {
  preview: CsvImportPreview
  accounts: Account[]
  categories: Category[]
  currencies: Currency[]
  isPending: boolean
  importError: string | null
  onConfirm: (mapping: CsvImportMapping) => void
  onRestart: () => void
}

function ImportReview({
  preview,
  accounts,
  categories,
  currencies,
  isPending,
  importError,
  onConfirm,
  onRestart,
}: ImportReviewProps) {
  const sortedAccounts = useMemo(
    () =>
      [...accounts].sort(
        (left, right) => Number(left.is_archived) - Number(right.is_archived),
      ),
    [accounts],
  )
  const activeCurrencies = useMemo(
    () => currencies.filter((currency) => currency.is_active),
    [currencies],
  )
  const baseCurrencyCode =
    activeCurrencies.find((currency) => currency.is_base)?.code ??
    activeCurrencies[0]?.code ??
    ''
  const defaultAccountId = String(sortedAccounts[0]?.id ?? '')

  const [accountDrafts, setAccountDrafts] = useState<Record<string, AccountDraft>>(
    () => {
      const drafts: Record<string, AccountDraft> = {}
      for (const item of preview.accounts) {
        const currencyCode =
          item.currency &&
          activeCurrencies.some((currency) => currency.code === item.currency)
            ? item.currency
            : baseCurrencyCode
        if (item.matched_account_id) {
          drafts[item.name] = {
            action: 'existing',
            accountId: String(item.matched_account_id),
            type: 'card',
            currencyCode,
          }
        } else if (item.name) {
          drafts[item.name] = {
            action: 'create',
            accountId: defaultAccountId,
            type: 'card',
            currencyCode,
          }
        } else {
          drafts[item.name] = {
            action: 'existing',
            accountId: defaultAccountId,
            type: 'card',
            currencyCode,
          }
        }
      }
      return drafts
    },
  )

  const [categoryDrafts, setCategoryDrafts] = useState<
    Record<string, CategoryDraft>
  >(() => {
    const drafts: Record<string, CategoryDraft> = {}
    for (const item of preview.categories) {
      if (item.matched_category_id) {
        drafts[item.key] = {
          action: 'existing',
          categoryId: String(item.matched_category_id),
        }
      } else {
        const fallback = categories.find(
          (category) => category.kind === item.kind && !category.is_archived,
        )
        drafts[item.key] = {
          action: 'create',
          categoryId: fallback ? String(fallback.id) : '',
        }
      }
    }
    return drafts
  })

  const updateAccountDraft = (name: string, patch: Partial<AccountDraft>) => {
    setAccountDrafts((current) => ({
      ...current,
      [name]: { ...current[name], ...patch },
    }))
  }

  const updateCategoryDraft = (key: string, patch: Partial<CategoryDraft>) => {
    setCategoryDrafts((current) => ({
      ...current,
      [key]: { ...current[key], ...patch },
    }))
  }

  const validationError = useMemo(() => {
    if (sortedAccounts.length === 0) {
      return 'Сначала создайте хотя бы один счёт в разделе «Счета»'
    }
    for (const item of preview.accounts) {
      const draft = accountDrafts[item.name]
      if (!draft || draft.action === 'skip') {
        continue
      }
      if (draft.action === 'existing' && !draft.accountId) {
        return `Выберите счёт для «${item.name || 'строк без счёта'}»`
      }
      if (draft.action === 'create' && !draft.currencyCode) {
        return `Выберите валюту нового счёта для «${item.name}»`
      }
    }
    for (const item of preview.categories) {
      const draft = categoryDrafts[item.key]
      if (!draft || draft.action === 'skip') {
        continue
      }
      if (draft.action === 'existing' && !draft.categoryId) {
        return `Выберите категорию для «${item.name || 'без категории'}»`
      }
    }
    return null
  }, [accountDrafts, categoryDrafts, preview.accounts, preview.categories, sortedAccounts.length])

  const handleSubmit = () => {
    if (validationError) {
      toast(validationError, 'error')
      return
    }

    const accountsMapping: CsvImportMapping['accounts'] = {}
    for (const item of preview.accounts) {
      const draft = accountDrafts[item.name]
      if (!draft) {
        continue
      }
      if (draft.action === 'existing') {
        accountsMapping[item.name] = {
          action: 'existing',
          account_id: Number(draft.accountId),
        }
      } else if (draft.action === 'create') {
        accountsMapping[item.name] = {
          action: 'create',
          type: draft.type,
          currency_code: draft.currencyCode,
        }
      } else {
        accountsMapping[item.name] = { action: 'skip' }
      }
    }

    const categoriesMapping: CsvImportMapping['categories'] = {}
    for (const item of preview.categories) {
      const draft = categoryDrafts[item.key]
      if (!draft) {
        continue
      }
      if (draft.action === 'existing') {
        categoriesMapping[item.key] = {
          action: 'existing',
          category_id: Number(draft.categoryId),
        }
      } else if (draft.action === 'create') {
        categoriesMapping[item.key] = { action: 'create' }
      } else {
        categoriesMapping[item.key] = { action: 'skip' }
      }
    }

    onConfirm({ accounts: accountsMapping, categories: categoriesMapping })
  }

  const columnsText = Object.entries(preview.columns)
    .map(([field, header]) => `${columnLabels[field] ?? field} → «${header}»`)
    .join(', ')

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatBox label="Строк в файле" value={String(preview.total_rows)} />
        <StatBox label="Готово к импорту" value={String(preview.valid_rows)} />
        <StatBox
          label="С ошибками"
          value={String(preview.invalid_rows)}
          tone={preview.invalid_rows > 0 ? 'warning' : 'default'}
        />
        <StatBox
          label="Период"
          value={
            preview.date_from && preview.date_to
              ? `${formatFullDate(preview.date_from)} — ${formatFullDate(preview.date_to)}`
              : '—'
          }
          small
        />
      </div>

      <p className="text-[11px] leading-relaxed text-subtle">
        {columnsText && <>Колонки: {columnsText}. </>}
        Разделитель:{' '}
        {delimiterLabels[preview.delimiter] ?? `«${preview.delimiter}»`}, кодировка:{' '}
        {preview.encoding}.
      </p>

      {sortedAccounts.length === 0 && (
        <p className="rounded-[8px] border border-danger/25 bg-danger/[0.07] px-3 py-2.5 text-xs text-danger">
          В профиле нет ни одного счёта. Создайте счёт в разделе «Счета» и
          повторите импорт.
        </p>
      )}

      {preview.accounts.length > 0 && (
        <section className="overflow-hidden rounded-[10px] border border-line">
          <div className="border-b border-line bg-canvas px-3 py-2">
            <h3 className="text-xs font-medium text-fg">Счета</h3>
          </div>
          <div className="divide-y divide-line/70">
            {preview.accounts.map((item) => {
              const draft = accountDrafts[item.name]
              if (!draft) {
                return null
              }
              const isBlank = !item.name
              return (
                <div
                  key={item.name || '__blank__'}
                  className="flex flex-col gap-2.5 px-3 py-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-[13px] font-medium text-fg">
                      {item.name || 'Счёт не указан в файле'}
                    </p>
                    <p className="shrink-0 text-[11px] text-subtle">
                      {item.rows} оп.
                      {item.currency ? ` · ${item.currency}` : ''}
                    </p>
                  </div>
                  <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
                    <div className="min-w-0 sm:w-56 sm:shrink-0">
                      <Select
                        aria-label={`Действие для счёта ${item.name || 'без имени'}`}
                        value={draft.action}
                        onChange={(event) =>
                          updateAccountDraft(item.name, {
                            action: event.target.value as AccountDraft['action'],
                          })
                        }
                      >
                        <option value="existing">
                          {isBlank ? 'Выбрать счёт' : 'Сопоставить с существующим'}
                        </option>
                        {!isBlank && <option value="create">Создать новый счёт</option>}
                        <option value="skip">Пропустить строки</option>
                      </Select>
                    </div>

                    {draft.action === 'existing' && (
                      <div className="min-w-0 sm:flex-1">
                        <Select
                          aria-label={`Существующий счёт для ${item.name || 'строк без счёта'}`}
                          value={draft.accountId}
                          onChange={(event) =>
                            updateAccountDraft(item.name, {
                              accountId: event.target.value,
                            })
                          }
                        >
                          <option value="">Выберите счёт</option>
                          {sortedAccounts.map((account) => (
                            <option key={account.id} value={account.id}>
                              {account.name} · {account.currency.code}
                              {account.is_archived ? ' (архив)' : ''}
                            </option>
                          ))}
                        </Select>
                      </div>
                    )}

                    {draft.action === 'create' && (
                      <>
                        <div className="min-w-0 sm:w-32 sm:shrink-0">
                          <Select
                            aria-label={`Валюта нового счёта ${item.name}`}
                            value={draft.currencyCode}
                            onChange={(event) =>
                              updateAccountDraft(item.name, {
                                currencyCode: event.target.value,
                              })
                            }
                          >
                            <option value="">Валюта</option>
                            {activeCurrencies.map((currency) => (
                              <option key={currency.id} value={currency.code}>
                                {currency.code} · {currency.symbol}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div className="min-w-0 sm:flex-1">
                          <Select
                            aria-label={`Тип нового счёта ${item.name}`}
                            value={draft.type}
                            onChange={(event) =>
                              updateAccountDraft(item.name, {
                                type: event.target.value as AccountType,
                              })
                            }
                          >
                            {accountTypes.map((type) => (
                              <option key={type.value} value={type.value}>
                                {type.label}
                              </option>
                            ))}
                          </Select>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {preview.categories.length > 0 && (
        <section className="overflow-hidden rounded-[10px] border border-line">
          <div className="border-b border-line bg-canvas px-3 py-2">
            <h3 className="text-xs font-medium text-fg">Категории</h3>
          </div>
          <div className="divide-y divide-line/70">
            {preview.categories.map((item) => {
              const draft = categoryDrafts[item.key]
              if (!draft) {
                return null
              }
              const kindCategories = categories.filter(
                (category) => category.kind === item.kind,
              )
              const kindLabel = item.kind === 'income' ? 'Доход' : 'Расход'
              return (
                <div
                  key={item.key}
                  className="flex flex-col gap-2.5 px-3 py-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={cn(
                          'inline-flex h-4 shrink-0 items-center rounded-[4px] px-1.5 text-[10px] font-medium',
                          item.kind === 'income'
                            ? 'bg-success/15 text-success'
                            : 'bg-white/[0.06] text-muted',
                        )}
                      >
                        {kindLabel}
                      </span>
                      <p className="min-w-0 truncate text-[13px] font-medium text-fg">
                        {item.name || 'Без категории'}
                      </p>
                    </div>
                    <p className="shrink-0 text-[11px] text-subtle">
                      {item.rows} оп.{!item.name ? ' · «Прочее»' : ''}
                    </p>
                  </div>
                  <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
                    <div className="min-w-0 sm:w-56 sm:shrink-0">
                      <Select
                        aria-label={`Действие для категории ${item.name || 'без категории'}`}
                        value={draft.action}
                        onChange={(event) =>
                          updateCategoryDraft(item.key, {
                            action: event.target.value as CategoryDraft['action'],
                          })
                        }
                      >
                        <option value="create">
                          {item.name ? 'Создать новую категорию' : 'Создать «Прочее»'}
                        </option>
                        <option value="existing">Сопоставить с существующей</option>
                        <option value="skip">Пропустить строки</option>
                      </Select>
                    </div>
                    {draft.action === 'existing' && (
                      <div className="min-w-0 sm:flex-1">
                        <Select
                          aria-label={`Существующая категория для ${item.name || 'без категории'}`}
                          value={draft.categoryId}
                          onChange={(event) =>
                            updateCategoryDraft(item.key, {
                              categoryId: event.target.value,
                            })
                          }
                        >
                          <option value="">Выберите категорию</option>
                          {kindCategories.map((category) => (
                            <option key={category.id} value={category.id}>
                              {category.icon} {category.name}
                              {category.is_archived ? ' (архив)' : ''}
                            </option>
                          ))}
                        </Select>
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {preview.rows.length > 0 && (
        <section className="overflow-hidden rounded-[10px] border border-line">
          <div className="border-b border-line bg-canvas px-3 py-2">
            <h3 className="text-xs font-medium text-fg">
              Предпросмотр операций
              {preview.valid_rows > preview.rows.length && (
                <span className="font-normal text-subtle">
                  {' '}
                  · первые {preview.rows.length} из {preview.valid_rows}
                </span>
              )}
            </h3>
          </div>
          <div className="max-h-52 overflow-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-canvas text-[11px] text-subtle">
                <tr className="border-b border-line">
                  <th className="px-3 py-1.5 font-medium">Дата</th>
                  <th className="px-3 py-1.5 font-medium">Категория</th>
                  <th className="px-3 py-1.5 font-medium">Счёт</th>
                  <th className="px-3 py-1.5 text-right font-medium">Сумма</th>
                  <th className="px-3 py-1.5 font-medium">Комментарий</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {preview.rows.slice(0, 8).map((row) => (
                  <tr key={row.row}>
                    <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-muted">
                      {formatFullDate(row.date)}
                    </td>
                    <td className="max-w-36 truncate px-3 py-1.5 text-fg">
                      {row.category || 'Прочее'}
                    </td>
                    <td className="max-w-32 truncate px-3 py-1.5 text-muted">
                      {row.account || '—'}
                    </td>
                    <td
                      className={cn(
                        'whitespace-nowrap px-3 py-1.5 text-right font-medium tabular-nums',
                        row.kind === 'income' ? 'text-success' : 'text-fg',
                      )}
                    >
                      {row.kind === 'income' ? '+' : ''}
                      {formatNumber(Number(row.amount))}
                      {row.currency ? ` ${row.currency}` : ''}
                    </td>
                    <td className="max-w-48 truncate px-3 py-1.5 text-muted">
                      {row.payee || row.note || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {preview.errors_total > 0 && (
        <ErrorList
          title={`Строки с ошибками: ${preview.invalid_rows} — будут пропущены`}
          errors={preview.errors}
          total={preview.errors_total}
        />
      )}

      {importError && (
        <p className="rounded-[8px] border border-danger/25 bg-danger/[0.07] px-3 py-2.5 text-[13px] text-danger">
          {importError}
        </p>
      )}

      <div className="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
        <Button
          type="button"
          variant="secondary"
          onClick={onRestart}
          disabled={isPending}
        >
          Другой файл
        </Button>
        <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
          <Button
            type="button"
            onClick={handleSubmit}
            loading={isPending}
            disabled={preview.valid_rows === 0 || Boolean(validationError)}
          >
            Импортировать{preview.valid_rows > 0 ? ` (${preview.valid_rows})` : ''}
          </Button>
          {preview.valid_rows === 0 && (
            <p className="text-[11px] text-subtle">
              В файле нет строк, готовых к импорту.
            </p>
          )}
          {validationError && preview.valid_rows > 0 && (
            <p className="max-w-72 text-[11px] leading-snug text-warning sm:text-right">
              {validationError}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

interface ImportResultStepProps {
  result: CsvImportResult
  onDone: () => void
  onRestart: () => void
}

function ImportResultStep({ result, onDone, onRestart }: ImportResultStepProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3 rounded-[10px] border border-line bg-canvas px-3.5 py-3">
        <span
          className={cn(
            'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[8px] border',
            result.created > 0
              ? 'border-success/30 bg-success/10 text-success'
              : 'border-warning/30 bg-warning/10 text-warning',
          )}
        >
          <Icon name={result.created > 0 ? 'check' : 'info'} size={16} />
        </span>
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-fg">
            {result.created > 0
              ? `Импортировано операций: ${result.created}`
              : 'Операции не импортированы'}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted">
            {result.created > 0
              ? 'Списки операций, счетов и аналитика уже обновлены.'
              : 'Проверьте сопоставление счетов и категорий и попробуйте снова.'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatBox label="Создано" value={String(result.created)} />
        <StatBox
          label="Пропущено"
          value={String(result.skipped)}
          tone={result.skipped > 0 ? 'warning' : 'default'}
        />
        <StatBox label="Новых счетов" value={String(result.accounts_created)} />
        <StatBox
          label="Новых категорий"
          value={String(result.categories_created)}
        />
      </div>

      {result.date_from && result.date_to && (
        <p className="text-xs text-subtle">
          Период операций:{' '}
          <span className="text-muted">
            {formatFullDate(result.date_from)} — {formatFullDate(result.date_to)}
          </span>
        </p>
      )}

      {result.errors_total > 0 && (
        <ErrorList
          title={`Не импортировано: ${result.errors_total}`}
          errors={result.errors}
          total={result.errors_total}
        />
      )}

      <div className="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={onRestart}>
          Импортировать ещё
        </Button>
        <Button type="button" onClick={onDone}>
          Готово
        </Button>
      </div>
    </div>
  )
}

interface StatBoxProps {
  label: string
  value: string
  tone?: 'default' | 'warning'
  small?: boolean
}

function StatBox({ label, value, tone = 'default', small = false }: StatBoxProps) {
  return (
    <div className="min-w-0 rounded-[8px] border border-line bg-canvas px-3 py-2">
      <p className="text-[11px] text-subtle">{label}</p>
      <p
        className={cn(
          'mt-0.5 break-words font-medium tabular-nums',
          small ? 'text-[11px] leading-snug' : 'text-[15px]',
          tone === 'warning' ? 'text-warning' : 'text-fg',
        )}
      >
        {value}
      </p>
    </div>
  )
}

interface ErrorListProps {
  title: string
  errors: Array<{ row: number | null; message: string }>
  total: number
}

function ErrorList({ title, errors, total }: ErrorListProps) {
  return (
    <div className="rounded-[8px] border border-warning/25 bg-warning/[0.06] px-3 py-2.5">
      <p className="text-xs font-medium text-warning">{title}</p>
      {errors.length > 0 && (
        <ul className="mt-1.5 space-y-1 text-[11px] leading-relaxed text-warning/90">
          {errors.slice(0, 5).map((item, index) => (
            <li key={`${item.row ?? 'row'}-${index}`}>
              {item.row ? `Строка ${item.row}: ` : ''}
              {item.message}
            </li>
          ))}
        </ul>
      )}
      {total > errors.slice(0, 5).length && (
        <p className="mt-1 text-[11px] text-warning/75">
          И ещё {total - errors.slice(0, 5).length}…
        </p>
      )}
    </div>
  )
}
