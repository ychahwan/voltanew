const SMALL = [
  "صفر", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة",
  "ثمانية", "تسعة", "عشرة", "أحد عشر", "اثنا عشر", "ثلاثة عشر",
  "أربعة عشر", "خمسة عشر", "ستة عشر", "سبعة عشر", "ثمانية عشر", "تسعة عشر",
];
const TENS = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
const HUNDREDS = ["", "مئة", "مئتان", "ثلاثمئة", "أربعمئة", "خمسمئة", "ستمئة", "سبعمئة", "ثمانمئة", "تسعمئة"];
const SCALES = [
  ["", "", ""],
  ["ألف", "ألفان", "آلاف"],
  ["مليون", "مليونان", "ملايين"],
  ["مليار", "ملياران", "مليارات"],
  ["تريليون", "تريليونان", "تريليونات"],
] as const;

function underThousand(value: number): string {
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  const parts = [HUNDREDS[hundreds]];
  if (rest > 0) {
    parts.push(rest < 20 ? SMALL[rest]! : [rest % 10 ? SMALL[rest % 10] : "", TENS[Math.floor(rest / 10)]].filter(Boolean).join(" و "));
  }
  return parts.filter(Boolean).join(" و ");
}

export function arabicNumberWords(value: number): string {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error("Arabic number words require a non-negative safe integer");
  }
  if (value === 0) return SMALL[0]!;

  const parts: string[] = [];
  let remaining = value;
  let scale = 0;
  while (remaining > 0) {
    const group = remaining % 1000;
    if (group > 0) {
      const [singular, dual, plural] = SCALES[scale] ?? [];
      const words = underThousand(group);
      if (scale === 0) parts.unshift(words);
      else if (group === 1) parts.unshift(singular!);
      else if (group === 2) parts.unshift(dual!);
      else parts.unshift(`${words} ${group <= 10 ? plural : `${singular}ًا`}`);
    }
    remaining = Math.floor(remaining / 1000);
    scale += 1;
  }
  return parts.join(" و ");
}
