import type { FunctionReturnType } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import type { api } from "@/convex/_generated/api";
import {
  EXPENSE_CATEGORY_ICONS,
  EXPENSE_CATEGORY_COLORS,
  type ExpenseCategoryColor,
  type ExpenseCategoryIcon,
} from "@/lib/expenses";

export type ExpenseRow = FunctionReturnType<typeof api.expenses.listPage>["page"][number];
export type CategoryRow = FunctionReturnType<typeof api.expenses.listCategories>[number];
export type Currency = "USD" | "LBP";
export type CategoryEditForm = { name: string; icon: ExpenseCategoryIcon; color: ExpenseCategoryColor };

export function localDateValue(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isCurrency(value: string): value is Currency {
  return value === "USD" || value === "LBP";
}

export function isExpenseStatus(value: string): value is ExpenseForm["status"] {
  return value === "pending" || value === "paid";
}

export function isCategoryIcon(value: string): value is ExpenseCategoryIcon {
  return EXPENSE_CATEGORY_ICONS.some((icon) => icon === value);
}

export function isCategoryColor(value: string): value is ExpenseCategoryColor {
  return EXPENSE_CATEGORY_COLORS.some((color) => color === value);
}

export type ExpenseForm = {
  categoryId: Id<"expenseCategories"> | "";
  amount: string;
  currency: Currency;
  date: string;
  description: string;
  refCode: string;
  dueDate: string;
  status: "pending" | "paid";
};
