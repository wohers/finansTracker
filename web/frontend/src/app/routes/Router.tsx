import { Navigate, Route, Routes } from 'react-router-dom'

import { AccountsPage } from '@/pages/accounts/AccountsPage'
import { AnalyticsPage } from '@/pages/analytics/AnalyticsPage'
import { BudgetsPage } from '@/pages/budgets/BudgetsPage'
import { CategoriesPage } from '@/pages/categories/CategoriesPage'
import { DashboardPage } from '@/pages/dashboard/DashboardPage'
import { ForgotPasswordPage } from '@/pages/forgot-password/ForgotPasswordPage'
import { ResetPasswordPage } from '@/pages/forgot-password/ResetPasswordPage'
import { LoginPage } from '@/pages/login/LoginPage'
import { RegisterPage } from '@/pages/register/RegisterPage'
import { SettingsPage } from '@/pages/settings/SettingsPage'
import { TransactionsPage } from '@/pages/transactions/TransactionsPage'
import { WelcomePage } from '@/pages/welcome/WelcomePage'
import { AppLayout } from '@/widgets/layout/AppLayout'

import { ProtectedRoute, PublicRoute } from './guards'

export function Router() {
  return (
    <Routes>
      <Route element={<PublicRoute />}>
        <Route path="/welcome" element={<WelcomePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password/:uid" element={<ResetPasswordPage />} />
        <Route path="/reset-password/:uid/:token" element={<ResetPasswordPage />} />
      </Route>

      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/transactions" element={<TransactionsPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/budgets" element={<BudgetsPage />} />
          <Route path="/accounts" element={<AccountsPage />} />
          <Route path="/categories" element={<CategoriesPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
