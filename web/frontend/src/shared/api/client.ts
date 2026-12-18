const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8000/api'
export const CSRF_COOKIE_NAME = 'csrftoken'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'TRACE'])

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

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') {
    return null
  }
  const prefix = `${name}=`
  for (const part of document.cookie.split(';')) {
    const item = part.trim()
    if (item.startsWith(prefix)) {
      const raw = item.slice(prefix.length)
      try {
        return decodeURIComponent(raw)
      } catch {
        return raw
      }
    }
  }
  return null
}

function applyCsrfHeader(headers: Headers, method: string): void {
  if (SAFE_METHODS.has(method.toUpperCase())) {
    return
  }
  const csrfToken = readCookie(CSRF_COOKIE_NAME)
  if (csrfToken) {
    headers.set('X-CSRFToken', csrfToken)
  }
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

export async function clearApiCache(): Promise<void> {
  if (typeof caches === 'undefined') {
    return
  }
  try {
    const keys = await caches.keys()
    await Promise.all(
      keys.filter((key) => key === 'api-cache').map((key) => caches.delete(key)),
    )
  } catch {
    // Cache API недоступен (например, небезопасный контекст) — в памяти данные уже очищены.
  }
}

function notifyUnauthorized(): void {
  void clearApiCache()
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('auth:unauthorized'))
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  signal?: AbortSignal
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET'
  const headers = new Headers()
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData

  if (options.body !== undefined && !isFormData) {
    headers.set('Content-Type', 'application/json')
  }
  applyCsrfHeader(headers, method)

  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    credentials: 'include',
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

  if (response.status === 401) {
    notifyUnauthorized()
  }

  if (!response.ok) {
    throw new ApiError(
      extractMessage(payload, `Ошибка запроса (${response.status})`),
      response.status,
      payload,
    )
  }

  return payload as T
}

export async function apiDownload(
  path: string,
): Promise<{ blob: Blob; filename: string | null }> {
  const headers = new Headers()

  const response = await fetch(`${API_URL}${path}`, {
    headers,
    credentials: 'include',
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

    if (response.status === 401) {
      notifyUnauthorized()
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
