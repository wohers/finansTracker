import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import { useAuthStore } from '@/entities/session/authStore'
import { apiDownload, apiRequest } from '@/shared/api/client'
import type {
  Account,
  AccountType,
  AnalyticsData,
  ApiEnvelope,
  AuthPayload,
  Budget,
  BudgetSummary,
  Category,
  CategoryKind,
  CsvImportMapping,
  CsvImportPreview,
  CsvImportResult,
  Currency,
  DashboardData,
  MonthlyReport,
  Paginated,
  PeriodReport,
  RegularPayment,
  Transaction,
  TransactionFilters,
  User,
} from '@/shared/api/types'

export interface LoginInput {
  email: string
  password: string
}

export interface RegisterInput {
  email: string
  first_name: string
  second_name: string
  password: string
  preferred_currency: number
}

export interface TransactionInput {
  kind: 'income' | 'expense'
  amount: number
  account_id: number
  category_id: number
  date: string
  note?: string
  payee?: string
}

export interface TransferInput {
  from_account_id: number
  to_account_id: number
  amount: number
  date?: string
  note?: string
  amount_to?: number
}

export interface AccountInput {
  name: string
  type: AccountType
  currency_id: number
  initial_balance: number
}

export interface AccountUpdateInput {
  name?: string
  is_archived?: boolean
}

export interface CategoryInput {
  name: string
  kind: CategoryKind
  icon: string
  color: string
}

export interface CategoryUpdateInput {
  name?: string
  icon?: string
  color?: string
  is_archived?: boolean
}

export interface ProfileInput {
  first_name?: string
  second_name?: string
  payday?: number | null
  buffer_percent?: number
  preferred_currency_id?: number
}

export interface ChangePasswordInput {
  current_password: string
  new_password: string
}

export interface ResetPasswordInput {
  uid: string
  token: string
  new_password: string
}

export interface DeleteAccountInput {
  password: string
  confirm: string
}

export interface BudgetInput {
  category_id: number
  amount: number
}

export interface BudgetUpdateInput {
  amount?: number
}

export interface RegularPaymentInput {
  name: string
  amount: number
  currency_id: number
  day_of_month: number
  account_id?: number | null
  category_id?: number | null
}

export interface RegularPaymentUpdateInput {
  name?: string
  amount?: number
  currency_id?: number
  day_of_month?: number
  account_id?: number | null
  category_id?: number | null
  is_active?: boolean
}

function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value))
    }
  })
  const query = search.toString()
  return query ? `?${query}` : ''
}

async function invalidateFinance(queryClient: QueryClient) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    queryClient.invalidateQueries({ queryKey: ['transactions'] }),
    queryClient.invalidateQueries({ queryKey: ['accounts'] }),
    queryClient.invalidateQueries({ queryKey: ['regular-payments'] }),
    queryClient.invalidateQueries({ queryKey: ['monthly-report'] }),
    queryClient.invalidateQueries({ queryKey: ['analytics'] }),
    queryClient.invalidateQueries({ queryKey: ['period-report'] }),
    queryClient.invalidateQueries({ queryKey: ['budgets'] }),
    queryClient.invalidateQueries({ queryKey: ['categories'] }),
    queryClient.invalidateQueries({ queryKey: ['me'] }),
  ])
}

export function useLogin() {
  const setAuth = useAuthStore((state) => state.setAuth)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: LoginInput) =>
      apiRequest<ApiEnvelope<AuthPayload>>('/login/', { method: 'POST', body: input }),
    onSuccess: (response) => {
      setAuth(response.data.token, response.data.user)
      queryClient.invalidateQueries()
    },
  })
}

export function useRegister() {
  const setAuth = useAuthStore((state) => state.setAuth)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: RegisterInput) =>
      apiRequest<ApiEnvelope<AuthPayload>>('/register/', { method: 'POST', body: input }),
    onSuccess: (response) => {
      setAuth(response.data.token, response.data.user)
      queryClient.invalidateQueries()
    },
  })
}

export async function clearApiCache() {
  if (typeof caches === 'undefined') {
    return
  }
  try {
    const keys = await caches.keys()
    await Promise.all(
      keys.filter((key) => key === 'api-cache').map((key) => caches.delete(key)),
    )
  } catch {
    // Cache API недоступен (например, небезопасный контекст) — данные в памяти уже очищены.
  }
}

export function useLogout() {
  const logout = useAuthStore((state) => state.logout)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => apiRequest('/logout/', { method: 'POST' }),
    onSettled: async () => {
      logout()
      queryClient.clear()
      await clearApiCache()
    },
  })
}

export function useChangePassword() {
  const setToken = useAuthStore((state) => state.setToken)

  return useMutation({
    mutationFn: (input: ChangePasswordInput) =>
      apiRequest<ApiEnvelope<{ token: string; message: string }>>('/account/password/', {
        method: 'POST',
        body: input,
      }),
    onSuccess: (response) => {
      setToken(response.data.token)
    },
  })
}

export function useRequestPasswordReset() {
  return useMutation({
    mutationFn: (email: string) =>
      apiRequest<ApiEnvelope<{ message: string }>>('/password-reset/', {
        method: 'POST',
        body: { email },
      }),
  })
}

export function useConfirmPasswordReset() {
  return useMutation({
    mutationFn: (input: ResetPasswordInput) =>
      apiRequest<ApiEnvelope<{ message: string }>>('/password-reset/confirm/', {
        method: 'POST',
        body: input,
      }),
  })
}

export function useDeleteUserAccount() {
  return useMutation({
    mutationFn: (input: DeleteAccountInput) =>
      apiRequest<ApiEnvelope<{ message: string }>>('/account/delete/', {
        method: 'POST',
        body: input,
      }),
  })
}

export function useMe() {
  const token = useAuthStore((state) => state.token)

  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      const response = await apiRequest<ApiEnvelope<{ user: User }>>('/me/')
      return response.data.user
    },
    enabled: Boolean(token),
    retry: false,
    staleTime: 60_000,
  })
}

export function useUpdateProfile() {
  const setUser = useAuthStore((state) => state.setUser)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: ProfileInput) =>
      apiRequest<ApiEnvelope<{ user: User }>>('/profile/', { method: 'PATCH', body: input }),
    onSuccess: async (response) => {
      setUser(response.data.user)
      await invalidateFinance(queryClient)
    },
  })
}

export function useCurrencies() {
  return useQuery({
    queryKey: ['currencies'],
    queryFn: async () => {
      const response = await apiRequest<ApiEnvelope<{ currencies: Currency[] }>>('/currencies/')
      return response.data.currencies
    },
    staleTime: 10 * 60_000,
  })
}

export function useDashboard(month?: string) {
  const token = useAuthStore((state) => state.token)

  return useQuery({
    queryKey: ['dashboard', month ?? 'current'],
    queryFn: async () => {
      const response = await apiRequest<ApiEnvelope<DashboardData>>(
        `/dashboard/${buildQuery({ month })}`,
      )
      return response.data
    },
    enabled: Boolean(token),
  })
}

export function useAccounts() {
  const token = useAuthStore((state) => state.token)

  return useQuery({
    queryKey: ['accounts'],
    queryFn: async () => {
      const response = await apiRequest<Paginated<Account>>('/accounts/')
      return response.results
    },
    enabled: Boolean(token),
  })
}

export function useCreateAccount() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: AccountInput) =>
      apiRequest<Account>('/accounts/', { method: 'POST', body: input }),
    onSuccess: () => invalidateFinance(queryClient),
  })
}

export function useUpdateAccount() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: AccountUpdateInput }) =>
      apiRequest<Account>(`/accounts/${id}/`, { method: 'PATCH', body: input }),
    onSuccess: () => invalidateFinance(queryClient),
  })
}

export function useDeleteAccount() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: number) =>
      apiRequest<null>(`/accounts/${id}/`, { method: 'DELETE' }),
    onSuccess: () => invalidateFinance(queryClient),
  })
}

export function useCategories(kind?: CategoryKind) {
  const token = useAuthStore((state) => state.token)

  return useQuery({
    queryKey: ['categories', kind ?? 'all'],
    queryFn: async () => {
      const response = await apiRequest<Paginated<Category>>(
        `/categories/${buildQuery({ kind })}`,
      )
      return response.results
    },
    enabled: Boolean(token),
    staleTime: 5 * 60_000,
  })
}

export function useCreateCategory() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: CategoryInput) =>
      apiRequest<Category>('/categories/', { method: 'POST', body: input }),
    onSuccess: () => invalidateFinance(queryClient),
  })
}

export function useUpdateCategory() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: CategoryUpdateInput }) =>
      apiRequest<Category>(`/categories/${id}/`, { method: 'PATCH', body: input }),
    onSuccess: () => invalidateFinance(queryClient),
  })
}

export function useDeleteCategory() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: number) =>
      apiRequest<null>(`/categories/${id}/`, { method: 'DELETE' }),
    onSuccess: () => invalidateFinance(queryClient),
  })
}

export function useTransactions(filters: TransactionFilters) {
  const token = useAuthStore((state) => state.token)

  return useQuery({
    queryKey: ['transactions', filters],
    queryFn: async () => {
      const response = await apiRequest<Paginated<Transaction>>(
        `/transactions/${buildQuery({
          page: filters.page,
          kind: filters.kind,
          account: filters.account,
          category: filters.category,
          search: filters.search,
          month: filters.month,
          date_from: filters.date_from,
          date_to: filters.date_to,
          ordering: '-date',
        })}`,
      )
      return response
    },
    enabled: Boolean(token),
  })
}

export function useMonthlyReport(
  month: string,
  filters: { account?: number | ''; category?: number | '' } = {},
) {
  const token = useAuthStore((state) => state.token)

  return useQuery({
    queryKey: ['monthly-report', month, filters.account ?? '', filters.category ?? ''],
    queryFn: async () => {
      const response = await apiRequest<ApiEnvelope<MonthlyReport>>(
        `/reports/monthly/${buildQuery({
          month,
          account: filters.account,
          category: filters.category,
        })}`,
      )
      return response.data
    },
    enabled: Boolean(token),
    staleTime: 60_000,
  })
}

export function useAnalytics(month: string, months: number) {
  const token = useAuthStore((state) => state.token)

  return useQuery({
    queryKey: ['analytics', month, months],
    queryFn: async () => {
      const response = await apiRequest<ApiEnvelope<AnalyticsData>>(
        `/reports/analytics/${buildQuery({ month, months })}`,
      )
      return response.data
    },
    placeholderData: (previous) => previous,
    enabled: Boolean(token),
    staleTime: 60_000,
  })
}

export function usePeriodReport(filters: TransactionFilters) {
  const token = useAuthStore((state) => state.token)
  const rangeInvalid = Boolean(
    filters.date_from && filters.date_to && filters.date_from > filters.date_to,
  )

  return useQuery({
    queryKey: ['period-report', filters],
    queryFn: async () => {
      const response = await apiRequest<ApiEnvelope<PeriodReport>>(
        `/reports/period/${buildQuery({
          kind: filters.kind,
          account: filters.account,
          category: filters.category,
          search: filters.search,
          month: filters.month,
          date_from: filters.date_from,
          date_to: filters.date_to,
        })}`,
      )
      return response.data
    },
    placeholderData: (previous) => previous,
    enabled: Boolean(token) && !rangeInvalid,
    staleTime: 60_000,
  })
}

export function useBudgets(month: string) {
  const token = useAuthStore((state) => state.token)

  return useQuery({
    queryKey: ['budgets', month],
    queryFn: async () => {
      const response = await apiRequest<Paginated<Budget>>(
        `/budgets/${buildQuery({ month })}`,
      )
      return response.results
    },
    placeholderData: (previous) => previous,
    enabled: Boolean(token),
    staleTime: 60_000,
  })
}

export function useBudgetSummary(month: string) {
  const token = useAuthStore((state) => state.token)

  return useQuery({
    queryKey: ['budgets', 'summary', month],
    queryFn: async () => {
      const response = await apiRequest<ApiEnvelope<BudgetSummary>>(
        `/budgets/summary/${buildQuery({ month })}`,
      )
      return response.data
    },
    placeholderData: (previous) => previous,
    enabled: Boolean(token),
    staleTime: 60_000,
  })
}

export function useCreateBudget() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: BudgetInput) =>
      apiRequest<Budget>('/budgets/', { method: 'POST', body: input }),
    onSuccess: () => invalidateFinance(queryClient),
  })
}

export function useUpdateBudget() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: BudgetUpdateInput }) =>
      apiRequest<Budget>(`/budgets/${id}/`, { method: 'PATCH', body: input }),
    onSuccess: () => invalidateFinance(queryClient),
  })
}

export function useDeleteBudget() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: number) =>
      apiRequest<null>(`/budgets/${id}/`, { method: 'DELETE' }),
    onSuccess: () => invalidateFinance(queryClient),
  })
}

export function useCreateTransaction() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: TransactionInput) =>
      apiRequest<Transaction>('/transactions/', { method: 'POST', body: input }),
    onSuccess: () => invalidateFinance(queryClient),
  })
}

export function useCreateTransfer() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: TransferInput) =>
      apiRequest<ApiEnvelope<Transaction[]>>('/transactions/transfer/', {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => invalidateFinance(queryClient),
  })
}

export function useDeleteTransaction() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: number) => apiRequest(`/transactions/${id}/`, { method: 'DELETE' }),
    onSuccess: () => invalidateFinance(queryClient),
  })
}

export function downloadTransactionsCsv(filters: TransactionFilters) {
  return apiDownload(
    `/transactions/export/${buildQuery({
      kind: filters.kind,
      account: filters.account,
      category: filters.category,
      search: filters.search,
      month: filters.month,
      date_from: filters.date_from,
      date_to: filters.date_to,
    })}`,
  )
}

export function usePreviewTransactionsImport() {
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData()
      form.append('file', file)
      return apiRequest<ApiEnvelope<CsvImportPreview>>('/transactions/import/preview/', {
        method: 'POST',
        body: form,
      }).then((response) => response.data)
    },
  })
}

export function useImportTransactions() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ file, mapping }: { file: File; mapping: CsvImportMapping }) => {
      const form = new FormData()
      form.append('file', file)
      form.append('mapping', JSON.stringify(mapping))
      return apiRequest<ApiEnvelope<CsvImportResult>>('/transactions/import/', {
        method: 'POST',
        body: form,
      }).then((response) => response.data)
    },
    onSuccess: () => invalidateFinance(queryClient),
  })
}

export function useRegularPayments() {
  const token = useAuthStore((state) => state.token)

  return useQuery({
    queryKey: ['regular-payments'],
    queryFn: async () => {
      const response = await apiRequest<Paginated<RegularPayment>>('/regular-payments/')
      return response.results
    },
    enabled: Boolean(token),
  })
}

export function useCreateRegularPayment() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: RegularPaymentInput) =>
      apiRequest<RegularPayment>('/regular-payments/', { method: 'POST', body: input }),
    onSuccess: () => invalidateFinance(queryClient),
  })
}

export function useUpdateRegularPayment() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: RegularPaymentUpdateInput }) =>
      apiRequest<RegularPayment>(`/regular-payments/${id}/`, { method: 'PATCH', body: input }),
    onSuccess: () => invalidateFinance(queryClient),
  })
}

export function useDeleteRegularPayment() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: number) => apiRequest(`/regular-payments/${id}/`, { method: 'DELETE' }),
    onSuccess: () => invalidateFinance(queryClient),
  })
}
