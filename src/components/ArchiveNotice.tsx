import { Archive } from "lucide-react";

/** Shown on screens of a previous school year. Editing is switched off in the screens; the database does not enforce it yet. */
export const ArchiveNotice = () => (
  <div role="status" className="flex items-start gap-2 rounded-lg border border-gold bg-accent/40 p-3 text-sm">
    <Archive className="mt-0.5 h-4 w-4 shrink-0" />
    <p>זו שנה קודמת, ולכן היא לצפייה בלבד. אפשר לקרוא את התיעוד, אבל לא להוסיף, לערוך או למחוק.</p>
  </div>
);
