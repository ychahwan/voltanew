import { useState } from "react";

export function usePeriod(initial?: { year: number; month: number }) {
  const now = new Date();
  const [year, setYear] = useState(initial?.year ?? now.getFullYear());
  const [month, setMonth] = useState(initial?.month ?? now.getMonth() + 1);

  return {
    year,
    month,
    setYear,
    setMonth,
    period: { year, month },
    label: `${year}-${String(month).padStart(2, "0")}`,
  };
}
