import login from "@/assets/illustrations/login.webp";
import emptyJournal from "@/assets/illustrations/empty-journal.webp";
import newObservation from "@/assets/illustrations/new-observation.webp";
import myForms from "@/assets/illustrations/my-forms.webp";
import childCard from "@/assets/illustrations/child-card.webp";

const SOURCES = {
  login,
  "empty-journal": emptyJournal,
  "new-observation": newObservation,
  "my-forms": myForms,
  "child-card": childCard,
} as const;

export type IllustrationName = keyof typeof SOURCES;

/** Decorative pencil sketches. They carry no information, so screen readers skip them. */
export const Illustration = ({ name, className = "" }: { name: IllustrationName; className?: string }) => (
  <img src={SOURCES[name]} alt="" aria-hidden="true" loading="lazy" decoding="async" draggable={false} className={`select-none mix-blend-multiply ${className}`} />
);
