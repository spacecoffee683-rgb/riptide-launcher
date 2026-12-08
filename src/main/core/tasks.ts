import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import type { TaskProgress } from '../../shared/types'

export interface TaskHandle {
  id: string
  update(patch: Partial<TaskProgress>): void
  log(line: string): void
  done(message?: string): void
  fail(message: string): void
  setTotal(total: number): void
  addBytes(n: number): void
  addCurrent(n?: number): void
  readonly cancelled: boolean
  onCancel(cb: () => void): void
}

class Task implements TaskHandle {
  readonly id = randomUUID()
  progress: TaskProgress
  private lastEmit = 0
  private emitter: EventEmitter
  cancelCallbacks: (() => void)[] = []
  cancelled = false
  private speedBytes = 0
  private speedTime = Date.now()
  private pendingBytes = 0

  constructor(emitter: EventEmitter, init: { title: string; kind: TaskProgress['kind']; total?: number; stage?: string }) {
    this.emitter = emitter
    this.progress = {
      id: this.id,
      title: init.title,
      kind: init.kind,
      stage: init.stage ?? '准备中',
      current: 0,
      total: init.total ?? 0,
      bytes: 0,
      totalBytes: 0,
      speed: 0,
      status: 'running',
      startedAt: Date.now(),
    }
  }

  private emit(force = false): void {
    const now = Date.now()
    if (!force && now - this.lastEmit < 90) return
    this.lastEmit = now
    // 速度计算
    const dt = (now - this.speedTime) / 1000
    if (dt >= 0.4) {
      this.progress.speed = Math.round((this.speedBytes + this.pendingBytes) / dt)
      this.speedBytes = 0
      this.pendingBytes = 0
      this.speedTime = now
    }
    this.emitter.emit('task', { ...this.progress })
  }

  update(patch: Partial<TaskProgress>): void {
    this.progress = { ...this.progress, ...patch }
    this.emit()
  }

  log(line: string): void {
    this.emitter.emit('task-log', { taskId: this.id, line })
  }

  setTotal(total: number): void {
    this.progress.total = total
    this.emit()
  }

  addCurrent(n = 1): void {
    this.progress.current += n
    this.emit()
  }

  addBytes(n: number): void {
    this.progress.bytes += n
    this.pendingBytes += n
    this.emit()
  }

  done(message?: string): void {
    this.progress.status = 'done'
    this.progress.stage = '完成'
    this.progress.current = this.progress.total || this.progress.current
    this.progress.message = message
    this.progress.finishedAt = Date.now()
    this.progress.speed = 0
    this.emit(true)
  }

  fail(message: string): void {
    this.progress.status = 'error'
    this.progress.stage = '失败'
    this.progress.message = message
    this.progress.finishedAt = Date.now()
    this.progress.speed = 0
    this.emit(true)
  }

  cancel(): void {
    this.cancelled = true
    this.progress.status = 'cancelled'
    this.progress.stage = '已取消'
    this.progress.finishedAt = Date.now()
    this.emit(true)
    for (const cb of this.cancelCallbacks) {
      try {
        cb()
      } catch {
        /* ignore */
      }
    }
  }

  onCancel(cb: () => void): void {
    this.cancelCallbacks.push(cb)
  }
}

class TaskManager extends EventEmitter {
  private tasks = new Map<string, Task>()

  create(init: { title: string; kind: TaskProgress['kind']; total?: number; stage?: string }): TaskHandle {
    const task = new Task(this, init)
    this.tasks.set(task.id, task)
    task.update({})
    return task
  }

  cancel(id: string): void {
    this.tasks.get(id)?.cancel()
  }

  active(): TaskProgress[] {
    return [...this.tasks.values()].map((t) => t.progress).filter((p) => p.status === 'running' || p.status === 'queued')
  }

  recent(): TaskProgress[] {
    return [...this.tasks.values()].map((t) => t.progress).slice(-12)
  }
}

export const tasks = new TaskManager()
