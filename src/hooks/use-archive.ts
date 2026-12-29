import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { isPastSchoolYear } from "@/lib/school-year";

/** True when the given school year is over (the next September has begun). The screens use it for the read-only notice. */
export function useIsArchiveYear(yearId?: string | null): boolean {
  const { user } = useAuth();
  const [isArchive, setIsArchive] = useState(false);

  useEffect(() => {
    if (!user || !yearId) {
      setIsArchive(false);
      return;
    }
    supabase
      .from("school_years")
      .select("name")
      .eq("id", yearId)
      .maybeSingle()
      .then(({ data }) => setIsArchive(!!data && isPastSchoolYear(data.name)));
  }, [user, yearId]);

  return isArchive;
}
