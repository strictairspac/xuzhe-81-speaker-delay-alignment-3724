import type { SoundCheck, Zone } from '../core/types'

export const SHOW_MINUTES = 6 // 开场前剩余分钟
export const SEAT_MINUTES = 1 // 每座试听分钟
export const MIC_APPLICANTS = ['装台员', '巡视新人'] // 同时提交领用申请的两人

export type CheckSeat = { id: string; name: string; zone: Zone; priority: boolean; status: string }

export const checkSeats: CheckSeat[] = [
  { id: 'Q-1', name: '前区中轴座', zone: '前区', priority: false, status: '有旧读数' },
  { id: 'Q-2', name: '前区左靠道', zone: '前区', priority: false, status: '有旧读数' },
  { id: 'Q-3', name: '前区右靠道', zone: '前区', priority: false, status: '有旧读数' },
  { id: 'H-1', name: '后区补声位', zone: '后区', priority: true, status: '换箱后未测' },
]

export function travelMinutes(from: Zone, to: Zone) {
  if (from === to) return 0 // 同区走动忽略
  if (from === '台口') return to === '前区' ? 1 : 4
  if (to === '台口') return from === '前区' ? 1 : 4
  return 4 // 两区之间
}

export function freshSoundCheck(): SoundCheck {
  return { holder: null, zone: '台口', elapsed: 0, done: [], interrupted: false, requests: [] }
}

export type PlanStep =
  | { kind: 'travel'; from: Zone; to: Zone; minutes: number; start: number; end: number }
  | { kind: 'check'; seat: CheckSeat; minutes: number; start: number; end: number }

export type SkippedSeat = { seat: CheckSeat; reason: string }
export type Plan = { from: Zone; budget: number; steps: PlanStep[]; heard: CheckSeat[]; skipped: SkippedSeat[]; used: number; slack: number }

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items]
  return items.flatMap(item => permutations(items.filter(rest => rest !== item)).map(rest => [item, ...rest]))
}

function simulate(order: Zone[], pending: CheckSeat[], from: Zone, budget: number) {
  const byZone = new Map<Zone, CheckSeat[]>()
  for (const seat of pending) byZone.set(seat.zone, [...(byZone.get(seat.zone) ?? []), seat])
  for (const seats of byZone.values()) seats.sort((a, b) => Number(b.priority) - Number(a.priority))
  const steps: PlanStep[] = []
  const heard: CheckSeat[] = []
  const skipped: SkippedSeat[] = []
  let at = from
  let used = 0
  for (let stop = 0; stop < order.length; stop++) {
    const seats = byZone.get(order[stop]) ?? []
    if (!seats.length) continue
    const travel = travelMinutes(at, order[stop])
    if (used + travel + SEAT_MINUTES > budget) {
      // 连一座都听不了，本区及后面各区都排不上
      for (const rest of order.slice(stop)) {
        for (const seat of byZone.get(rest) ?? []) {
          skipped.push({ seat, reason: `从${at}过去需 ${travelMinutes(at, rest)} 分钟、试听 ${SEAT_MINUTES} 分钟，只剩 ${budget - used} 分钟` })
        }
      }
      break
    }
    if (travel) {
      steps.push({ kind: 'travel', from: at, to: order[stop], minutes: travel, start: used, end: used + travel })
      used += travel
      at = order[stop]
    }
    for (const seat of seats) {
      if (used + SEAT_MINUTES > budget) {
        skipped.push({ seat, reason: `试听需 ${SEAT_MINUTES} 分钟，只剩 ${budget - used} 分钟` })
        continue
      }
      steps.push({ kind: 'check', seat, minutes: SEAT_MINUTES, start: used, end: used + SEAT_MINUTES })
      used += SEAT_MINUTES
      heard.push(seat)
    }
  }
  return { steps, heard, skipped, used }
}

function rank(plan: Plan) {
  // 先保优先座，再尽量多听几座，同等情况选更早听完的走法
  return [plan.heard.filter(seat => seat.priority).length, plan.heard.length, -plan.used]
}

function better(a: Plan, b: Plan) {
  const x = rank(a)
  const y = rank(b)
  for (let index = 0; index < x.length; index++) if (x[index] !== y[index]) return x[index] - y[index]
  return 0
}

export function planSoundcheck(from: Zone, budget: number, skip: string[]): Plan {
  const pending = checkSeats.filter(seat => !skip.includes(seat.id))
  const zones = [...new Set(pending.map(seat => seat.zone))]
  let best: Plan | undefined
  for (const order of permutations(zones)) {
    const plan: Plan = { from, budget, ...simulate(order, pending, from, budget), slack: 0 }
    plan.slack = budget - plan.used
    if (!best || better(plan, best) > 0) best = plan
  }
  return best ?? { from, budget, steps: [], heard: [], skipped: [], used: 0, slack: budget }
}
