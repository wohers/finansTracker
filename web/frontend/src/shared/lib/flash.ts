const FLASH_KEY = 'finansTracker.flash'

/** One-time message shown on the next page (survives a route redirect). */
export function setFlash(message: string) {
  try {
    sessionStorage.setItem(FLASH_KEY, message)
  } catch {
    // sessionStorage может быть недоступен — сообщение просто не покажем.
  }
}

export function readFlash(): string | null {
  try {
    return sessionStorage.getItem(FLASH_KEY)
  } catch {
    return null
  }
}

export function clearFlash() {
  try {
    sessionStorage.removeItem(FLASH_KEY)
  } catch {
    // ignore
  }
}
