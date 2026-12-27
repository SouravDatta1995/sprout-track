# SDD ledger — plan: docs/superpowers/plans/2026-12-26-sprout-track-design-overhaul.md

Pre-flight:
- T1 -> T2, T3, T4, T5, T12: `--color-*` semantic tokens & `html.dark` variant match across all tasks.
- T2 -> T3, T4, T5, T9, T11, T12: `ActivityIcon` and `ActivityIconKey` match across all consumers.
- T6 -> T7, T8, T9, T11: `ActiveTimer` (`activeSide`, `leftDuration`, `rightDuration`, `goalVersion`, no `@@unique([babyId, kind])`), `BathLog.duration`, `Baby.wakeWindowMinutes`, `TIMER_GOAL_REACHED` match.
- T7 -> T8, T9, T10, T11: `src/lib/timers/types.ts` + `lifecycle.ts` + `/api/active-timers` match.
- T9 -> T10, T11: `useActiveTimers` snapshot/actions match callers.
- Final review note: user explicitly requested "no subagent please" — will perform self-review against diff at completion.
Task 1: complete (commits 080f301..81262a0, tests: npx vitest run tests/globals-theme-tokens.test.ts -> PASS)
Task 2: Ruling: Expanded vitest.config.ts include to include tests/**/*.test.tsx — plan specifies .tsx component tests and vitest only matched .test.ts — low risk (matches only new .test.tsx files).
Task 2: complete (commits 81262a0..df88e27, tests: npx vitest run tests/activity-icon.test.tsx -> PASS)
