// @ts-nocheck
/**
 * Tools §AG Stream 6 — category index for the Tools area.
 *
 * The coordinator mounts these panels in the Tools area (App.tsx)
 * under category "Daily life & productivity" (#91–100). This file
 * mounts nothing itself — it only exports the panel list.
 *
 * BUILT in this stream (new, local, this device only):
 *   #91 To-Do List, #92 Shopping List, #94 Income Tracker,
 *   #95 Habit Tracker, #96 Reminder Manager, #97 Calendar Planner,
 *   #99 World Population Counter, #100 Decision Maker.
 *
 * ALREADY EXISTED (reused, not rebuilt — exported here only so the
 * Tools area can mount them in this category):
 *   #93 Expense Tracker — server/lib/expenses.js + ExpensesSection
 *   #98 Birthday Reminder — server/lib/birthdays.js + BirthdaysSection
 *   Both need their usual props (userEmail / baseUrl / csrfToken /
 *   fetchFn); the coordinator passes them through as for the other
 *   server-backed sections.
 */
import type { ComponentType } from 'react';
import { TodoPanel } from './TodoPanel';
import { ShoppingPanel } from './ShoppingPanel';
import { IncomePanel } from './IncomePanel';
import { HabitPanel } from './HabitPanel';
import { ReminderPanel } from './ReminderPanel';
import { CalendarPanel } from './CalendarPanel';
import { PopulationPanel } from './PopulationPanel';
import { DecisionPanel } from './DecisionPanel';
import { ExpensesSection } from '../ExpensesSection';
import { BirthdaysSection } from '../BirthdaysSection';

export { TodoPanel, ShoppingPanel, IncomePanel, HabitPanel, ReminderPanel, CalendarPanel, PopulationPanel, DecisionPanel };

export interface S6ToolPanelEntry {
  /** Tool number in the 100-tools list. */
  id: number;
  title: string;
  category: string;
  /** 'built' = new in §AG Stream 6; 'existing' = reused, not rebuilt. */
  status: 'built' | 'existing';
  Component: ComponentType<Record<string, never>> | ComponentType<never>;
}

export const S6_TOOL_PANELS: S6ToolPanelEntry[] = [
  { id: 91, title: 'To-Do List', category: 'Daily life & productivity', status: 'built', Component: TodoPanel as ComponentType<never> },
  { id: 92, title: 'Shopping List', category: 'Daily life & productivity', status: 'built', Component: ShoppingPanel as ComponentType<never> },
  { id: 93, title: 'Expense Tracker', category: 'Daily life & productivity', status: 'existing', Component: ExpensesSection as unknown as ComponentType<never> },
  { id: 94, title: 'Income Tracker', category: 'Daily life & productivity', status: 'built', Component: IncomePanel as ComponentType<never> },
  { id: 95, title: 'Habit Tracker', category: 'Daily life & productivity', status: 'built', Component: HabitPanel as ComponentType<never> },
  { id: 96, title: 'Reminder Manager', category: 'Daily life & productivity', status: 'built', Component: ReminderPanel as ComponentType<never> },
  { id: 97, title: 'Calendar Planner', category: 'Daily life & productivity', status: 'built', Component: CalendarPanel as ComponentType<never> },
  { id: 98, title: 'Birthday Reminder', category: 'Daily life & productivity', status: 'existing', Component: BirthdaysSection as unknown as ComponentType<never> },
  { id: 99, title: 'World Population Counter', category: 'Daily life & productivity', status: 'built', Component: PopulationPanel as ComponentType<never> },
  { id: 100, title: 'Decision Maker', category: 'Daily life & productivity', status: 'built', Component: DecisionPanel as ComponentType<never> },
];
