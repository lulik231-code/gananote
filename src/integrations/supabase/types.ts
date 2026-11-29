// Types for the current Gananote Supabase schema (project bqnbmmfvjdzcmruthsxt).
// Regenerate with the Supabase CLI or MCP "generate_typescript_types" when the schema changes.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type AppRole = "admin" | "teacher";
export type ObservationCategory =
  | "gross_motor"
  | "fine_motor"
  | "language"
  | "math"
  | "literacy"
  | "social"
  | "emotional"
  | "funny_quotes";

type Table<Row, Required extends keyof Row = never> = {
  Row: Row;
  Insert: Pick<Row, Required> & Partial<Omit<Row, Required>>;
  Update: Partial<Row>;
  Relationships: [];
};

type ObservationRow = {
  category: ObservationCategory;
  child_id: string;
  created_at: string;
  id: string;
  observation_date: string;
  original_text: string;
  parsed_text: string | null;
  updated_at: string;
  user_id: string;
};

type ChildIdentityRow = {
  birth_date: string | null;
  carried_over_at: string | null;
  carried_over_from_year_id: string | null;
  carried_over_from_year_name: string | null;
  created_at: string;
  first_name: string;
  gender: string | null;
  id: string;
  last_name: string | null;
  notes: string | null;
  school_year_id: string;
  updated_at: string;
  user_id: string;
};

export type Database = {
  public: {
    Tables: {
      admin_notifications: Table<
        {
          created_at: string;
          id: string;
          is_read: boolean;
          message: string;
          related_user_id: string | null;
          title: string;
          type: string;
        },
        "message" | "title"
      >;
      ai_usage: Table<{ action: string; created_at: string; id: string; user_id: string }, "action" | "user_id">;
      audit_log: Table<
        { action: string; actor: string | null; at: string; id: number; row_id: string | null; table_name: string },
        "action" | "table_name"
      >;
      children: Table<ChildIdentityRow, "first_name" | "school_year_id" | "user_id">;
      deadlines: Table<
        {
          created_at: string;
          deadline_date: string | null;
          email_reminders_enabled: boolean;
          id: string;
          is_predefined: boolean;
          predefined_key: string | null;
          reminder_time: string | null;
          school_year_id: string;
          title: string;
          updated_at: string;
          user_id: string;
        },
        "school_year_id" | "title" | "user_id"
      >;
      observations: Table<ObservationRow, "category" | "child_id" | "original_text" | "user_id">;
      pedagogical_logs: Table<ObservationRow, "category" | "child_id" | "original_text" | "user_id">;
      profiles: Table<
        {
          created_at: string;
          email: string | null;
          full_name: string | null;
          id: string;
          is_active: boolean;
          updated_at: string;
          user_id: string;
        },
        "user_id"
      >;
      school_years: Table<
        { created_at: string; id: string; is_active: boolean; name: string; updated_at: string; user_id: string },
        "name" | "user_id"
      >;
      user_roles: Table<{ id: string; role: AppRole; user_id: string }, "role" | "user_id">;
    };
    Views: {
      // Decrypting view over children_identity_secure (names and birth date are encrypted at rest).
      children_identity: {
        Row: { [K in keyof ChildIdentityRow]: ChildIdentityRow[K] | null };
        Insert: Partial<ChildIdentityRow>;
        Update: Partial<ChildIdentityRow>;
        Relationships: [];
      };
    };
    Functions: {
      check_and_log_ai_usage: { Args: { p_action: string; p_limit: number }; Returns: Json };
      is_user_active: { Args: { _user_id: string }; Returns: boolean };
    };
    Enums: {
      app_role: AppRole;
      observation_category: ObservationCategory;
    };
    CompositeTypes: { [_ in never]: never };
  };
};

type PublicSchema = Database["public"];

export type Tables<T extends keyof (PublicSchema["Tables"] & PublicSchema["Views"])> = (PublicSchema["Tables"] &
  PublicSchema["Views"])[T]["Row"];
export type TablesInsert<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Insert"];
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Update"];
export type Enums<T extends keyof PublicSchema["Enums"]> = PublicSchema["Enums"][T];
