/** Favourite camera ids, kept in localStorage. */
const KEY = 'webcam.favourites.v1';

export class Favourites {
  private ids: Set<string>;
  private listeners = new Set<() => void>();

  constructor(private storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()) {
    this.ids = new Set(read(storage));
  }

  get all(): ReadonlySet<string> {
    return this.ids;
  }

  has(id: string): boolean {
    return this.ids.has(id);
  }

  toggle(id: string): boolean {
    if (this.ids.has(id)) this.ids.delete(id);
    else this.ids.add(id);
    try {
      this.storage?.setItem(KEY, JSON.stringify([...this.ids]));
    } catch {
      /* storage full or blocked: keep the in-memory set */
    }
    for (const fn of this.listeners) fn();
    return this.ids.has(id);
  }

  onChange(fn: () => void): void {
    this.listeners.add(fn);
  }
}

function read(storage: Pick<Storage, 'getItem'> | null): string[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
