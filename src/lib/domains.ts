// Developmental areas shown on the child card and in the form review step.
// "independence" has no observation category yet, so it reads as not documented until one exists.
export const DOMAINS: { key: string; label: string; categories: string[] }[] = [
  { key: "language", label: "שפה ותקשורת", categories: ["language", "literacy"] },
  { key: "social", label: "חברתי ורגשי", categories: ["social", "emotional"] },
  { key: "motor", label: "מוטוריקה", categories: ["gross_motor", "fine_motor"] },
  { key: "thinking", label: "חשיבה ולמידה", categories: ["math"] },
  { key: "independence", label: "עצמאות ותפקודי יום-יום", categories: [] },
];
