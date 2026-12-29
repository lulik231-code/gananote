import { anonymizeText } from "@/lib/pii-anonymizer";
import { maskNames, nameVariants } from "@/lib/mask-names";

type Kid = { id: string; first_name: string; last_name?: string | null };

/**
 * The text stored for one child of a group observation: this child's name becomes the usual placeholder
 * (so it can be shown again later), and the names of the other children in the group are hidden.
 */
export function groupRowText(text: string, child: Kid, group: Kid[]): string {
  const own = anonymizeText(text.trim(), child.first_name, child.last_name);
  const others = group.filter((k) => k.id !== child.id);
  return maskNames(own, nameVariants(others)).text;
}
