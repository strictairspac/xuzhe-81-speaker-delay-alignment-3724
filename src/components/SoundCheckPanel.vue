<script setup lang="ts">
import { computed, ref } from 'vue'
import { MIC_APPLICANTS, SHOW_MINUTES, checkSeats, planSoundcheck } from '../domain/soundcheck'
import { rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'

const app = useWorkspace()
const feedback = ref('')
const sc = computed(() => app.state.soundcheck)
const readonly = computed(() => app.state.role === 'reader')
const remaining = computed(() => SHOW_MINUTES - sc.value.elapsed)
const plan = computed(() => planSoundcheck(sc.value.zone, remaining.value, sc.value.done))
const heardOrder = computed(() => new Map(plan.value.heard.map((seat, index) => [seat.id, index + 1])))
const skippedReason = computed(() => new Map(plan.value.skipped.map(entry => [entry.seat.id, entry.reason])))

function run(action: () => string) {
  feedback.value = action()
}
</script>

<template>
  <section class="panel soundcheck" aria-label="开场前试听排程">
    <h2>开场前试听排程</h2>
    <p>还剩 {{ SHOW_MINUTES }} 分钟开场。台口到前区 1 分钟、到后区 4 分钟，两区之间 4 分钟；每座试听 1 分钟，同区走动忽略。排程先保换箱后的后区优先座，再尽量多听几座。</p>
    <div class="mic-row">
      <StatusPill :tone="sc.holder ? 'good' : 'neutral'">{{ sc.holder ? `话筒在${sc.holder}手中` : '话筒在台口待命' }}</StatusPill>
      <StatusPill :tone="sc.interrupted ? 'warn' : 'neutral'">{{ sc.interrupted ? '试听已中断' : `话筒位于${sc.zone}` }}</StatusPill>
      <small>已用 {{ sc.elapsed }} / {{ SHOW_MINUTES }} 分钟 · 已听完 {{ sc.done.length }} / {{ checkSeats.length }} 座</small>
    </div>
    <div class="actions">
      <AppButton v-for="actor in MIC_APPLICANTS" :key="actor" :disabled="readonly" @click="run(() => workspace.requestMic(actor))">{{ actor }}申请领用</AppButton>
      <AppButton v-if="sc.holder" :disabled="readonly" @click="run(() => workspace.releaseMic())">归还话筒</AppButton>
      <AppButton v-if="sc.holder && !sc.interrupted" primary :disabled="readonly || !plan.steps.length" @click="run(() => workspace.advanceSoundCheck())">执行下一步</AppButton>
      <AppButton v-if="sc.holder" :disabled="readonly" @click="run(() => workspace.setInterrupted(!sc.interrupted))">{{ sc.interrupted ? '恢复排程' : '中断试听' }}</AppButton>
      <AppButton v-if="sc.elapsed || sc.done.length || sc.requests.length" :disabled="readonly" @click="run(() => workspace.resetSoundCheck())">重新排程</AppButton>
    </div>
    <p v-if="feedback" class="feedback" role="alert">{{ feedback }}</p>
    <p v-if="sc.interrupted" class="muted">恢复排程后将从{{ sc.zone }}接着排：扣除已用 {{ sc.elapsed }} 分钟（剩 {{ remaining }} 分钟），跳过已听完的 {{ sc.done.length }} 座。</p>
    <h3>试听顺序</h3>
    <ol v-if="plan.steps.length" class="timeline">
      <li v-for="(step, index) in plan.steps" :key="index" :class="{ next: !index && !sc.interrupted }">
        <span class="time">{{ step.start }}–{{ step.end }} 分钟</span>
        <span v-if="step.kind === 'travel'">{{ step.from }} → {{ step.to }} · 转场 {{ step.minutes }} 分钟</span>
        <span v-else>{{ step.seat.name }} · 试听 {{ step.minutes }} 分钟 <StatusPill v-if="step.seat.priority" tone="warn">换箱后优先</StatusPill></span>
      </li>
    </ol>
    <p v-else class="empty">剩余 {{ remaining }} 分钟排不上任何座位。</p>
    <h3>座位清单</h3>
    <ul class="seat-check-list">
      <li v-for="seat in checkSeats" :key="seat.id">
        <span>{{ seat.name }} <small>{{ seat.zone }} · {{ seat.status }}</small></span>
        <StatusPill v-if="sc.done.includes(seat.id)" tone="good">已听完</StatusPill>
        <StatusPill v-else-if="heardOrder.has(seat.id)">第 {{ heardOrder.get(seat.id) }} 座</StatusPill>
        <span v-else class="skip"><StatusPill tone="warn">未排上</StatusPill><small class="reason">{{ skippedReason.get(seat.id) }}</small></span>
      </li>
    </ul>
    <template v-if="sc.requests.length">
      <h3>领用记录</h3>
      <ul class="request-log">
        <li v-for="(request, index) in sc.requests" :key="index">{{ rowTime(request.at) }} · {{ request.actor }}申请领用 — {{ request.granted ? '已交给' : '未交给（话筒只交给一人）' }}</li>
      </ul>
    </template>
  </section>
</template>
