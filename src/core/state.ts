import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { SHOW_MINUTES, freshSoundCheck, planSoundcheck } from '../domain/soundcheck'
import { readState, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import type { Item, Parameters, Role, Snapshot, State } from './types'

export function createWorkspace() {
  let current: State = readState() ?? { items: structuredClone(seedRecords), runs: [], handoffs: [], role: 'operator', soundcheck: freshSoundCheck() }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          result: evaluate(items, parameters),
        }
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
    requestMic(actor: string) {
      if (current.role === 'reader') return '访客仅可查看试听排程。'
      const sc = current.soundcheck
      if (sc.holder === actor) return `话筒已在${actor}手中，无需重复领用。`
      // 领用申请与持筒状态在同一次提交里判定，两人同时申请时只有先提交的一人拿到话筒
      const granted = !sc.holder
      const requests = [{ at: new Date().toISOString(), actor, granted }, ...sc.requests]
      const error = commit({ ...current, soundcheck: { ...sc, holder: sc.holder ?? actor, requests } })
      if (error) return error
      return granted ? '' : `话筒只交给一人：${sc.holder}已领用，${actor}的申请未获准。`
    },
    releaseMic() {
      if (current.role === 'reader') return '访客仅可查看试听排程。'
      if (!current.soundcheck.holder) return '话筒当前无人领用。'
      return commit({ ...current, soundcheck: { ...current.soundcheck, holder: null } })
    },
    advanceSoundCheck() {
      if (current.role === 'reader') return '访客仅可查看试听排程。'
      const sc = current.soundcheck
      if (!sc.holder) return '请先由一人领用话筒。'
      if (sc.interrupted) return '试听已中断，请先恢复排程。'
      const step = planSoundcheck(sc.zone, SHOW_MINUTES - sc.elapsed, sc.done).steps[0]
      if (!step) return '当前排程已没有可执行的步骤。'
      const next = { ...sc, elapsed: sc.elapsed + step.minutes }
      if (step.kind === 'travel') next.zone = step.to
      else next.done = [...sc.done, step.seat.id]
      return commit({ ...current, soundcheck: next })
    },
    setInterrupted(interrupted: boolean) {
      if (current.role === 'reader') return '访客仅可查看试听排程。'
      if (interrupted && !current.soundcheck.holder) return '话筒未领用，没有进行中的试听。'
      return commit({ ...current, soundcheck: { ...current.soundcheck, interrupted } })
    },
    resetSoundCheck() {
      if (current.role === 'reader') return '访客仅可查看试听排程。'
      return commit({ ...current, soundcheck: freshSoundCheck() })
    },
  }
}

export const workspace = createWorkspace()
