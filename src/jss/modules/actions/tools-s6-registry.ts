// @ts-nocheck
/**
 * Tools §AG Stream 6 — action registry for the coordinator.
 *
 * The coordinator wires this into src/modules/actions/registry.ts
 * (one `registerAction(...)` call per entry, or a loop over the
 * array) and adds the new kinds to the ParsedCommand union in
 * src/modules/command-engine/parser.ts. Nothing in this file edits
 * a shared file itself.
 *
 * Actions (local, this device only — no server, no TXS):
 *  - tools_s6_list_todos / complete_todo / clear_todos   (#91)
 *  - tools_s6_add_shopping_item / list_shopping / check_shopping_item (#92)
 *  - tools_s6_add_income / list_income                   (#94)
 *  - tools_s6_add_habit / complete_habit / list_habits   (#95)
 *  - tools_s6_list_reminders / complete_reminder         (#96)
 *  - tools_s6_list_calendar                              (#97)
 *  - tools_s6_get_population                             (#99)
 *  - tools_s6_decide                                     (#100)
 *
 * NOT here (already existed, reused not rebuilt):
 *  - #91 add → create_task (TXS); #93 expenses (server +
 *    ExpensesSection); #96 add → create_reminder; #97 add →
 *    create_calendar_event (TXS); #98 birthdays (server +
 *    BirthdaysSection). Their panels are exported from
 *    src/components/tools/s6-index.tsx for the Tools area.
 */
import type { ActionDefinition } from './types';
import { listTodosAction, completeTodoAction, clearTodosAction } from './tools-s6-todo';
import { addShoppingItemAction, listShoppingAction, checkShoppingItemAction } from './tools-s6-shopping';
import { addIncomeAction, listIncomeAction } from './tools-s6-income';
import { addHabitAction, completeHabitAction, listHabitsAction } from './tools-s6-habit';
import { listRemindersAction, completeReminderAction } from './tools-s6-reminder';
import { listCalendarAction } from './tools-s6-calendar';
import { getPopulationAction } from './tools-s6-population';
import { decideAction } from './tools-s6-decision';

export const TOOLS_S6_ACTIONS: ActionDefinition[] = [
  listTodosAction,
  completeTodoAction,
  clearTodosAction,
  addShoppingItemAction,
  listShoppingAction,
  checkShoppingItemAction,
  addIncomeAction,
  listIncomeAction,
  addHabitAction,
  completeHabitAction,
  listHabitsAction,
  listRemindersAction,
  completeReminderAction,
  listCalendarAction,
  getPopulationAction,
  decideAction,
];
