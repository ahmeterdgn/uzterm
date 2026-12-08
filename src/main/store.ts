import fs from 'node:fs'
import { dirname } from 'node:path'

export function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T
  } catch {
    return fallback
  }
}

export function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, file)
}

/** A JSON file written at most every `delay` ms. */
export class JsonFile<T> {
  private timer?: NodeJS.Timeout
  private value: T

  constructor(
    private readonly file: string,
    fallback: T,
    private readonly delay = 400
  ) {
    this.value = readJson(file, fallback)
  }

  get(): T {
    return this.value
  }

  set(value: T): void {
    this.value = value
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), this.delay)
  }

  flush(): void {
    clearTimeout(this.timer)
    try {
      writeJson(this.file, this.value)
    } catch {
      /* disk full or read-only: keep running */
    }
  }
}
