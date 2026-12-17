const WELCOME_SEEN_KEY = 'finansTracker.welcomeSeen'

export function hasSeenWelcome(): boolean {
  try {
    return localStorage.getItem(WELCOME_SEEN_KEY) === '1'
  } catch {
    return false
  }
}

export function markWelcomeSeen(): void {
  try {
    localStorage.setItem(WELCOME_SEEN_KEY, '1')
  } catch {
    // Приватный режим или отключённое хранилище — просто покажем welcome снова.
  }
}
