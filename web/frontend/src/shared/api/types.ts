export type Money = string | number

export interface Currency {
  id: number
  code: string
  name: string
  symbol: string
  rate_to_usd: string
  is_base: boolean
  is_active: boolean
}

export interface User {
  id: number
  email: string
  first_name: string
  second_name: string
  is_staff: boolean
  preferred_currency: Currency | null
  payday: number | null
  buffer_percent: string
}

export type AccountType = 'cash' | 'card' | 'bank' | 'savings' | 'credit' | 'crypto'

export interface Account {
  id: number
  name: string
  type: AccountType
  type_display: string
  currency: Currency
  initial_balance: string
  balance: Money
  transactions_count: number | null
  is_archived: boolean
  created_at: string
}

export type CategoryKind = 'income' | 'expense'

export interface Category {
  id: number
  name: string
  kind: CategoryKind
  icon: string
  color: string
  parent: number | null
  is_archived: boolean
  transactions_count: number | null
  created_at: string
}

export type TransactionKind = 'income' | 'expense' | 'transfer_in' | 'transfer_out'

export interface Transaction {
  id: number
  kind: TransactionKind
  amount: Money
  account: Account
  category: Category | null
  currency: Currency
  exchange_rate: string
  base_amount: Money
  date: string
  note: string
  payee: string
  transfer_id: string | null
  created_at: string
}

export interface SafeToSpend {
  available: Money
  daily_limit: Money
  liquid: Money
  fixed_upcoming: Money
  buffer_amount: Money
  buffer_percent: Money
  days_left: number
  next_income_date: string
  payday: number | null
  currency_code: string | null
  currency_symbol: string | null
}

export interface MonthlySummary {
  label: string
  income: Money
  expense: Money
  net: Money
}

export interface TopCategory {
  id: number
  name: string
  icon: string
  color: string
  total: Money
}

export interface DashboardData {
  base_currency: Currency | null
  total_balance: Money
  accounts: Account[]
  month: MonthlySummary
  top_categories: TopCategory[]
  recent_transactions: Transaction[]
  safe_to_spend: SafeToSpend
}

export interface RegularPayment {
  id: number
  name: string
  amount: string
  currency: Currency
  day_of_month: number
  account: Account | null
  category: Category | null
  is_active: boolean
  active_from: string
  created_at: string
}

export interface Paginated<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export interface ApiEnvelope<T> {
  data: T
}

export interface AuthPayload {
  token: string
  user: User
}

export interface TransactionFilters {
  page?: number
  kind?: 'income' | 'expense' | 'transfer' | ''
  account?: number | ''
  category?: number | ''
  search?: string
  month?: string
  date_from?: string
  date_to?: string
}

export interface MonthlyReportCategory {
  id: number
  name: string
  icon: string
  color: string
  kind: CategoryKind
  total: Money
}

export interface MonthlyReport {
  month: string
  income: Money
  expense: Money
  net: Money
  by_category: MonthlyReportCategory[]
}

export interface TrendPoint {
  month: string
  income: Money
  expense: Money
  net: Money
}

export interface DailyExpensePoint {
  date: string
  total: Money
}

export interface AnalyticsAccount {
  id: number
  name: string
  type: AccountType
  type_display: string
  income: Money
  expense: Money
}

export interface AnalyticsData {
  month: string
  base_currency: Currency | null
  current: {
    income: Money
    expense: Money
    net: Money
    transactions_count: number
    days_counted: number
    days_in_month: number
    avg_daily_expense: Money
    forecast_expense: Money
  }
  previous: {
    month: string
    income: Money
    expense: Money
    net: Money
    avg_daily_expense: Money
  }
  change: {
    income_percent: number | null
    expense_percent: number | null
    net_percent: number | null
  }
  trend: TrendPoint[]
  daily_expense: DailyExpensePoint[]
  by_category: MonthlyReportCategory[]
  by_account: AnalyticsAccount[]
}

export type BudgetStatus = 'ok' | 'warning' | 'exceeded'

export interface Budget {
  id: number
  category: Category
  amount: Money
  spent: Money
  remaining: Money
  percent: number
  status: BudgetStatus
  created_at: string
  updated_at: string
}

export interface UnbudgetedCategory {
  id: number
  name: string
  icon: string
  color: string
  is_archived: boolean
  total: Money
}

export interface BudgetSummary {
  month: string
  base_currency: Currency | null
  total_budget: Money
  total_spent: Money
  remaining: Money
  percent: number
  status: BudgetStatus
  budgets_count: number
  warning_count: number
  exceeded_count: number
  unbudgeted: UnbudgetedCategory[]
}

export interface PeriodReport {
  date_from: string | null
  date_to: string | null
  income: Money
  expense: Money
  net: Money
  transactions_count: number
  previous: {
    date_from: string
    date_to: string
    income: Money
    expense: Money
    net: Money
    transactions_count: number
  } | null
  change: {
    income_percent: number | null
    expense_percent: number | null
    net_percent: number | null
  }
  by_category: MonthlyReportCategory[]
}

export interface CsvImportAccountPreview {
  name: string
  rows: number
  currency: string
  matched_account_id: number | null
}

export interface CsvImportCategoryPreview {
  key: string
  name: string
  kind: CategoryKind
  rows: number
  matched_category_id: number | null
}

export interface CsvImportPreviewRow {
  row: number
  date: string
  kind: CategoryKind
  amount: string
  currency: string
  account: string
  category: string
  payee: string
  note: string
}

export interface CsvImportError {
  row: number | null
  message: string
}

export interface CsvImportPreview {
  filename: string
  encoding: string
  delimiter: string
  columns: Record<string, string>
  total_rows: number
  valid_rows: number
  invalid_rows: number
  date_from: string | null
  date_to: string | null
  accounts: CsvImportAccountPreview[]
  categories: CsvImportCategoryPreview[]
  rows: CsvImportPreviewRow[]
  errors: CsvImportError[]
  errors_total: number
}

export interface CsvImportAccountMapping {
  action: 'existing' | 'create' | 'skip'
  account_id?: number | null
  type?: AccountType
  currency_code?: string
}

export interface CsvImportCategoryMapping {
  action: 'existing' | 'create' | 'skip'
  category_id?: number | null
}

export interface CsvImportMapping {
  default_account_id?: number | null
  accounts: Record<string, CsvImportAccountMapping>
  categories: Record<string, CsvImportCategoryMapping>
}

export interface CsvImportResult {
  created: number
  skipped: number
  total_rows: number
  accounts_created: number
  categories_created: number
  date_from: string | null
  date_to: string | null
  errors: CsvImportError[]
  errors_total: number
}
