import { useState } from 'react'

import {
  useCategories,
  useCreateCategory,
  useDeleteCategory,
  useUpdateCategory,
} from '@/shared/api/queries'
import type { Category, CategoryKind } from '@/shared/api/types'
import { cn } from '@/shared/lib/cn'
import { useOnlineStatus } from '@/shared/lib/useOnlineStatus'
import { Button } from '@/shared/ui/Button'
import { Card } from '@/shared/ui/Card'
import { EmptyState } from '@/shared/ui/EmptyState'
import { Icon } from '@/shared/ui/Icon'
import { Input } from '@/shared/ui/Input'
import { Modal } from '@/shared/ui/Modal'
import { PageHeader } from '@/shared/ui/PageHeader'
import { PageLoader } from '@/shared/ui/Spinner'
import { toast } from '@/shared/ui/toastStore'

const ICON_PRESETS = [
  '🛒',
  '🍔',
  '☕',
  '🚗',
  '🏠',
  '💊',
  '👕',
  '🎬',
  '📱',
  '🛍️',
  '✈️',
  '🎓',
  '🐾',
  '🏋️',
  '🎮',
  '💡',
  '💼',
  '🧑‍💻',
  '🎁',
  '📦',
]

const COLOR_PRESETS = [
  '#22c55e',
  '#10b981',
  '#06b6d4',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#ef4444',
  '#f97316',
  '#eab308',
  '#64748b',
]

const FALLBACK_ICON = '📁'
const FALLBACK_COLOR = '#64748b'

function operationsLabel(count: number): string {
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 === 1 && mod100 !== 11) {
    return `${count} операция`
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} операции`
  }
  return `${count} операций`
}

function CategoryCard({
  category,
  onEdit,
  onArchive,
  onDelete,
}: {
  category: Category
  onEdit: (category: Category) => void
  onArchive: (category: Category) => void
  onDelete: (category: Category) => void
}) {
  const archived = category.is_archived
  const count = category.transactions_count ?? 0
  const hasOperations = count > 0

  return (
    <Card className={cn('flex flex-col gap-3 p-4', archived && 'bg-surface/60')}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-[7px] border border-line bg-white/[0.02] text-[16px] leading-none">
            {category.icon || FALLBACK_ICON}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium text-fg">{category.name}</p>
            <p className="mt-0.5 text-xs tabular-nums text-subtle">
              {hasOperations ? operationsLabel(count) : 'Без операций'}
            </p>
          </div>
        </div>
        {archived && (
          <span className="shrink-0 rounded-[6px] border border-line bg-white/[0.03] px-1.5 py-0.5 text-[11px] text-subtle">
            В архиве
          </span>
        )}
      </div>

      <div className="mt-auto flex flex-col gap-2 border-t border-line pt-2.5">
        <div className="flex items-start gap-1">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5">
            <button
              type="button"
              onClick={() => onEdit(category)}
              className="rounded-[6px] px-1.5 py-1.5 text-xs text-muted transition-colors duration-200 hover:bg-white/[0.04] hover:text-fg"
            >
              Изменить
            </button>
            <button
              type="button"
              onClick={() => onArchive(category)}
              className="rounded-[6px] px-1.5 py-1.5 text-xs text-muted transition-colors duration-200 hover:bg-white/[0.04] hover:text-fg"
            >
              {archived ? 'Вернуть из архива' : 'В архив'}
            </button>
          </div>
          <button
            type="button"
            onClick={() => onDelete(category)}
            disabled={hasOperations}
            title={
              hasOperations
                ? 'Есть операции — используйте архив'
                : 'Удалить категорию без операций'
            }
            className={cn(
              'shrink-0 rounded-[6px] px-1.5 py-1.5 text-xs transition-colors duration-200',
              hasOperations
                ? 'cursor-not-allowed text-faint'
                : 'text-danger/90 hover:bg-danger/10 hover:text-danger',
            )}
          >
            Удалить
          </button>
        </div>

        {hasOperations && (
          <p className="text-[11px] leading-snug text-faint">
            Есть операции — удалить нельзя, используйте архив.
          </p>
        )}
      </div>
    </Card>
  )
}

export function CategoriesPage() {
  const isOnline = useOnlineStatus()
  const { data: categories, isLoading } = useCategories()
  const createCategory = useCreateCategory()
  const updateCategory = useUpdateCategory()
  const deleteCategory = useDeleteCategory()

  const [activeKind, setActiveKind] = useState<CategoryKind>('expense')
  const [isEditorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<Category | null>(null)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<CategoryKind>('expense')
  const [icon, setIcon] = useState(FALLBACK_ICON)
  const [color, setColor] = useState(FALLBACK_COLOR)
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null)

  const activeCategories = (categories ?? []).filter(
    (category) => category.kind === activeKind && !category.is_archived,
  )
  const archivedCategories = (categories ?? []).filter(
    (category) => category.kind === activeKind && category.is_archived,
  )
  const expenseCount = (categories ?? []).filter(
    (category) => category.kind === 'expense' && !category.is_archived,
  ).length
  const incomeCount = (categories ?? []).filter(
    (category) => category.kind === 'income' && !category.is_archived,
  ).length

  const openCreate = () => {
    createCategory.reset()
    updateCategory.reset()
    setEditing(null)
    setName('')
    setKind(activeKind)
    setIcon(FALLBACK_ICON)
    setColor(FALLBACK_COLOR)
    setEditorOpen(true)
  }

  const openEdit = (category: Category) => {
    createCategory.reset()
    updateCategory.reset()
    setEditing(category)
    setName(category.name)
    setKind(category.kind)
    setIcon(category.icon || FALLBACK_ICON)
    setColor(category.color || FALLBACK_COLOR)
    setEditorOpen(true)
  }

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) {
      toast('Введите название категории', 'error')
      return
    }

    const payload = {
      name: trimmed,
      icon: icon.trim() || FALLBACK_ICON,
      color: /^#[0-9a-f]{6}$/i.test(color) ? color : FALLBACK_COLOR,
    }

    if (editing) {
      updateCategory.mutate(
        { id: editing.id, input: payload },
        {
          onSuccess: () => {
            toast('Категория обновлена')
            setEditorOpen(false)
          },
          onError: (error) => toast(error.message, 'error'),
        },
      )
      return
    }

    createCategory.mutate(
      { ...payload, kind },
      {
        onSuccess: (created) => {
          toast('Категория создана')
          setActiveKind(created.kind)
          setEditorOpen(false)
        },
        onError: (error) => toast(error.message, 'error'),
      },
    )
  }

  const handleArchive = (category: Category) => {
    updateCategory.mutate(
      { id: category.id, input: { is_archived: !category.is_archived } },
      {
        onSuccess: () => {
          toast(category.is_archived ? 'Категория возвращена из архива' : 'Категория в архиве')
        },
        onError: (error) => toast(error.message, 'error'),
      },
    )
  }

  const handleDelete = () => {
    if (!deleteTarget) {
      return
    }
    deleteCategory.mutate(deleteTarget.id, {
      onSuccess: () => {
        toast('Категория удалена')
        setDeleteTarget(null)
      },
      onError: (error) => toast(error.message, 'error'),
    })
  }

  const mutationError = editing ? updateCategory.error : createCategory.error
  const isSaving = editing ? updateCategory.isPending : createCategory.isPending

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Категории"
        description="Иконки, цвета и архивирование — для доходов и расходов отдельно"
      >
        <Button
          onClick={openCreate}
          disabled={!isOnline}
          title={!isOnline ? 'Нужен интернет, чтобы создать категорию' : undefined}
        >
          <Icon name="plus" size={14} />
          Категория
        </Button>
      </PageHeader>

      <div className="flex w-full gap-0.5 rounded-[8px] border border-line bg-canvas p-0.5 sm:w-auto sm:self-start">
        <button
          type="button"
          onClick={() => setActiveKind('expense')}
          className={cn(
            'flex h-8 flex-1 items-center justify-center gap-2 rounded-[6px] px-3 text-[13px] transition-colors duration-200 sm:flex-none',
            activeKind === 'expense'
              ? 'bg-white/[0.07] font-medium text-fg'
              : 'text-muted hover:text-fg',
          )}
        >
          Расходы
          <span
            className={cn(
              'rounded-[5px] px-1.5 py-0.5 text-[11px] tabular-nums',
              activeKind === 'expense' ? 'bg-white/[0.08] text-muted' : 'text-subtle',
            )}
          >
            {expenseCount}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setActiveKind('income')}
          className={cn(
            'flex h-8 flex-1 items-center justify-center gap-2 rounded-[6px] px-3 text-[13px] transition-colors duration-200 sm:flex-none',
            activeKind === 'income'
              ? 'bg-white/[0.07] font-medium text-fg'
              : 'text-muted hover:text-fg',
          )}
        >
          Доходы
          <span
            className={cn(
              'rounded-[5px] px-1.5 py-0.5 text-[11px] tabular-nums',
              activeKind === 'income' ? 'bg-white/[0.08] text-muted' : 'text-subtle',
            )}
          >
            {incomeCount}
          </span>
        </button>
      </div>

      {isLoading ? (
        <PageLoader />
      ) : activeCategories.length === 0 && archivedCategories.length === 0 ? (
        <EmptyState
          icon="categories"
          title={activeKind === 'expense' ? 'Категорий расходов нет' : 'Категорий доходов нет'}
          description="Создайте категорию — она появится при добавлении операций."
          action={
            <Button
              size="sm"
              onClick={openCreate}
              disabled={!isOnline}
              title={!isOnline ? 'Нужен интернет, чтобы создать категорию' : undefined}
            >
              Создать категорию
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          {activeCategories.length === 0 ? (
            <Card>
              <p className="text-[13px] text-fg">Все категории этого типа в архиве.</p>
              <p className="mt-1 text-xs text-subtle">
                Верните категорию из архива ниже, чтобы снова выбирать её в операциях.
              </p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {activeCategories.map((category) => (
                <CategoryCard
                  key={category.id}
                  category={category}
                  onEdit={openEdit}
                  onArchive={handleArchive}
                  onDelete={setDeleteTarget}
                />
              ))}
            </div>
          )}

          {archivedCategories.length > 0 && (
            <details className="rounded-[10px] border border-line bg-panel px-4 py-3">
              <summary className="cursor-pointer select-none text-[13px] font-medium text-muted transition-colors duration-200 hover:text-fg">
                Архив · {archivedCategories.length}
              </summary>
              <p className="mt-1.5 text-xs leading-relaxed text-subtle">
                Архивные категории не предлагаются в новых операциях, но остаются в истории и
                отчётах.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {archivedCategories.map((category) => (
                  <CategoryCard
                    key={category.id}
                    category={category}
                    onEdit={openEdit}
                    onArchive={handleArchive}
                    onDelete={setDeleteTarget}
                  />
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      <Modal
        open={isEditorOpen}
        onClose={() => setEditorOpen(false)}
        title={editing ? 'Изменить категорию' : 'Новая категория'}
        description={
          editing
            ? 'Название, иконка и цвет применяются к истории операций'
            : 'Категория появится в выборе при добавлении операций'
        }
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Input
            label="Название"
            name="category_name"
            required
            autoFocus
            maxLength={100}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Например, Доставка еды"
          />

          <div>
            <p className="mb-1.5 text-xs font-medium text-muted">Тип</p>
            <div className="grid grid-cols-2 gap-2">
              {(['expense', 'income'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setKind(value)}
                  disabled={Boolean(editing)}
                  className={cn(
                    'h-9 rounded-[8px] border text-[13px] transition-colors duration-200',
                    kind === value
                      ? 'border-accent/60 bg-accent/10 font-medium text-fg'
                      : 'border-line text-muted hover:border-line-strong hover:text-fg',
                    editing && 'cursor-not-allowed opacity-50',
                  )}
                >
                  {value === 'expense' ? 'Расход' : 'Доход'}
                </button>
              ))}
            </div>
            {editing && (
              <p className="mt-1.5 text-[11px] text-subtle">Тип категории изменить нельзя.</p>
            )}
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium text-muted">Иконка</p>
            <div className="grid grid-cols-10 gap-1.5">
              {ICON_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setIcon(preset)}
                  aria-label={`Иконка ${preset}`}
                  className={cn(
                    'flex aspect-square items-center justify-center rounded-[6px] border text-base transition-colors duration-200',
                    icon === preset
                      ? 'border-accent/60 bg-accent/10'
                      : 'border-line hover:border-line-strong hover:bg-white/[0.03]',
                  )}
                >
                  {preset}
                </button>
              ))}
            </div>
            <Input
              label="Своя иконка"
              name="category_icon"
              maxLength={8}
              value={icon}
              onChange={(event) => setIcon(event.target.value)}
              hint="Можно вставить любой эмодзи"
              className="mt-2"
            />
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium text-muted">Цвет</p>
            <div className="flex flex-wrap items-center gap-2">
              {COLOR_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setColor(preset)}
                  aria-label={`Цвет ${preset}`}
                  className={cn(
                    'size-6 rounded-[6px] border-2 transition-colors duration-200',
                    color.toLowerCase() === preset
                      ? 'border-fg'
                      : 'border-transparent hover:border-white/30',
                  )}
                  style={{ backgroundColor: preset }}
                />
              ))}
              <label className="ml-1 flex items-center gap-2 text-xs text-subtle">
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(color) ? color : FALLBACK_COLOR}
                  onChange={(event) => setColor(event.target.value)}
                  className="h-7 w-9 cursor-pointer rounded-[6px] border border-line bg-transparent"
                  aria-label="Свой цвет"
                />
                свой
              </label>
            </div>
          </div>

          {mutationError && (
            <p className="rounded-[8px] border border-danger/25 bg-danger/[0.07] px-3 py-2.5 text-[13px] text-danger">
              {mutationError.message}
            </p>
          )}

          <div className="mt-1 flex gap-2">
            <Button type="submit" loading={isSaving} className="flex-1">
              {editing ? 'Сохранить' : 'Создать'}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setEditorOpen(false)}>
              Отмена
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Удалить категорию?"
      >
        <p className="text-[13px] text-fg">
          Категория «{deleteTarget?.name}» будет удалена безвозвратно.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-subtle">
          В категории нет операций, поэтому история и отчёты не пострадают.
        </p>

        {deleteCategory.error && (
          <p className="mt-3 rounded-[8px] border border-danger/25 bg-danger/[0.07] px-3 py-2.5 text-[13px] text-danger">
            {deleteCategory.error.message}
          </p>
        )}

        <div className="mt-4 flex gap-2">
          <Button
            variant="danger"
            loading={deleteCategory.isPending}
            onClick={handleDelete}
            className="flex-1"
          >
            Удалить
          </Button>
          <Button type="button" variant="secondary" onClick={() => setDeleteTarget(null)}>
            Отмена
          </Button>
        </div>
      </Modal>
    </div>
  )
}
