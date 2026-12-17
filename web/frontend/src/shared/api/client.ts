const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8000/api'
export const TOKEN_KEY = 'finansTracker.token'

interface ErrorPayload {
  error?: {
    details?: string
    errors?: unknown
  }
  detail?: string
  message?: string
}

export class ApiError extends Error {
  status: number
  payload: unknown

  constructor(message: string, status: number, payload: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.payload = payload
  }
}

function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

function extractMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== 'object') {
    return fallback
  }

  const parsed = payload as ErrorPayload
  const errors = parsed.error?.errors

  if (errors && typeof errors === 'object') {
    const values = Object.values(errors as Record<string, unknown>).flat()
    const first = values.find((value) => typeof value === 'string')
    if (first) {
      return String(first)
    }
  }

  return parsed.error?.details ?? parsed.detail ?? parsed.message ?? fallback
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  signal?: AbortSignal
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers()
  const token = getToken()
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData

  if (options.body !== undefined && !isFormData) {
    headers.set('Content-Type', 'application/json')
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  const response = await fetch(`${API_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body:
      options.body === undefined
        ? undefined
        : isFormData
          ? (options.body as FormData)
          : JSON.stringify(options.body),
    signal: options.signal,
  }).catch((error: unknown) => {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error
    }
    throw new ApiError(
      'Нет подключения к интернету. Проверьте сеть и повторите.',
      0,
      null,
    )
  })

  const text = await response.text()
  let payload: unknown = null

  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = text
    }
  }

  if (response.status === 401 && token) {
    localStorage.removeItem(TOKEN_KEY)
    if (window.location.pathname !== '/login') {
      window.location.assign('/login')
    }
  }

  if (!response.ok) {
    const message =
      response.status === 401 && !token
        ? 'Неверный email или пароль'
        : extractMessage(payload, `Ошибка запроса (${response.status})`)

    throw new ApiError(message, response.status, payload)
  }

  return payload as T
}

export async function apiDownload(
  path: string,
): Promise<{ blob: Blob; filename: string | null }> {
  const headers = new Headers()
  const token = getToken()

  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  const response = await fetch(`${API_URL}${path}`, { headers }).catch((error: unknown) => {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error
    }
    throw new ApiError(
      'Нет подключения к интернету. Проверьте сеть и повторите.',
      0,
      null,
    )
  })

  if (!response.ok) {
    const text = await response.text()
    let payload: unknown = null
    if (text) {
      try {
        payload = JSON.parse(text)
      } catch {
        payload = text
      }
    }

    if (response.status === 401 && token) {
      localStorage.removeItem(TOKEN_KEY)
      if (window.location.pathname !== '/login') {
        window.location.assign('/login')
      }
    }

    throw new ApiError(
      extractMessage(payload, `Ошибка запроса (${response.status})`),
      response.status,
      payload,
    )
  }

  const disposition = response.headers.get('Content-Disposition') ?? ''
  const match = /filename="?([^";]+)"?/i.exec(disposition)
  return { blob: await response.blob(), filename: match?.[1] ?? null }
}
