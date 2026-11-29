import type { Tables } from "@/integrations/supabase/types";

type SchoolYear = Tables<"school_years">;

export interface DeletionNotification {
  yearId: string;
  yearName: string;
  deletionDate: Date;
  daysRemaining: number;
  message: string;
}

const RETENTION_YEARS = 4;

export function getDeletionDate(createdAt: string): Date {
  const date = new Date(createdAt);
  date.setFullYear(date.getFullYear() + RETENTION_YEARS);
  return date;
}

export function getDeletionNotifications(years: SchoolYear[]): DeletionNotification[] {
  const now = new Date();
  const notifications: DeletionNotification[] = [];
  const thresholds = [30, 21, 14, 7, 1];

  for (const year of years) {
    const deletionDate = getDeletionDate(year.created_at);
    const diffMs = deletionDate.getTime() - now.getTime();
    const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    if (daysRemaining <= 0) continue;

    for (const threshold of thresholds) {
      if (daysRemaining <= threshold) {
        let message: string;
        if (daysRemaining <= 1) {
          message = `שנת "${year.name}" תימחק מחר! גבה את הנתונים עכשיו.`;
        } else if (daysRemaining <= 7) {
          message = `שנת "${year.name}" תימחק בעוד ${daysRemaining} ימים.`;
        } else if (daysRemaining <= 14) {
          message = `שנת "${year.name}" תימחק בעוד שבועיים.`;
        } else if (daysRemaining <= 21) {
          message = `שנת "${year.name}" תימחק בעוד 3 שבועות.`;
        } else {
          message = `שנת "${year.name}" תימחק בעוד חודש.`;
        }

        notifications.push({ yearId: year.id, yearName: year.name, deletionDate, daysRemaining, message });
        break;
      }
    }
  }

  return notifications.sort((a, b) => a.daysRemaining - b.daysRemaining);
}

export function isExpired(createdAt: string): boolean {
  return getDeletionDate(createdAt).getTime() < Date.now();
}
