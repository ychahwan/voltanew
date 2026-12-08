import {
  Building2,
  Cable,
  CircleEllipsis,
  Droplets,
  Fuel,
  Package,
  Tag,
  Truck,
  Users,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { ExpenseCategoryColor, ExpenseCategoryIcon } from "@/lib/expenses";
import { isCategoryColor, isCategoryIcon } from "./expense-form";

const CATEGORY_ICONS: Record<ExpenseCategoryIcon, LucideIcon> = {
  Fuel,
  Droplets,
  Wrench,
  Package,
  Zap,
  Cable,
  Users,
  Building2,
  Truck,
  CircleEllipsis,
  Tag,
};

const CATEGORY_CHIP: Record<ExpenseCategoryColor, string> = {
  amber: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  orange: "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300",
  sky: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  violet: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  yellow: "bg-yellow-100 text-yellow-700 dark:bg-yellow-950 dark:text-yellow-300",
  cyan: "bg-cyan-100 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300",
  emerald: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  rose: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
  indigo: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300",
  slate: "bg-slate-100 text-slate-700 dark:bg-slate-950 dark:text-slate-300",
};

export function CategoryIcon({ icon, color }: { icon: string; color: string }) {
  const Icon = CATEGORY_ICONS[isCategoryIcon(icon) ? icon : "Tag"] ?? Tag;
  const chip = CATEGORY_CHIP[isCategoryColor(color) ? color : "slate"];
  return (
    <span
      className={`inline-flex size-7 shrink-0 items-center justify-center rounded-lg ${
        chip
      }`}
    >
      <Icon className="size-4" />
    </span>
  );
}
