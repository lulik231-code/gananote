import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";

/** True when the given school year is not the newest one. The screens use it to show a read-only notice. */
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
      .select("id")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .then(({ data }) => setIsArchive(!!data && data.length > 0 && data[0].id !== yearId));
  }, [user, yearId]);

  return isArchive;
}
