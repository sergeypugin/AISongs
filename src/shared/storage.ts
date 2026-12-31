// Обёртки хранилищ: в приватном режиме браузер бросает исключение
// на setItem/getItem -- молча работаем без запоминания

export function readJSON<T>(storage: Storage, key: string): T | null {
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) as T : null;
  } catch {
    return null;
  }
}

export function writeJSON(storage: Storage, key: string, value: unknown): void {
  // JSON.stringify(undefined) дал бы строку "undefined" -- не пишем вовсе
  if (value === undefined) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    /* приватный режим -- переживем */
  }
}
