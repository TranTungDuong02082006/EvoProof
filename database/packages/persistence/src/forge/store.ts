export type Stored<T> = { key: string; version: number; value: T }
export type Change = { key: string; expected: number; value?: unknown }

export interface ReviewStore {
  get<T>(key: string): Promise<Stored<T> | undefined>
  scan<T>(prefix: string, after: string, limit: number): Promise<Stored<T>[]>
  // A missing record has version 0. Without a value the operation only checks the version.
  commit(changes: readonly Change[]): Promise<boolean>
}
