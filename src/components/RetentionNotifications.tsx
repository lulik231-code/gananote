import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertTriangle } from "lucide-react";
import type { DeletionNotification } from "@/lib/retention-utils";

interface Props {
  notifications: DeletionNotification[];
}

export const RetentionNotifications = ({ notifications }: Props) => {
  if (notifications.length === 0) return null;

  return (
    <div className="space-y-2">
      {notifications.map((n) => (
        <Alert key={n.yearId} variant={n.daysRemaining <= 7 ? "destructive" : "default"} className="animate-fade-in">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle className="text-sm font-medium">התראת מחיקה אוטומטית</AlertTitle>
          <AlertDescription className="text-sm">{n.message} מומלץ לגבות את הנתונים לפני כן.</AlertDescription>
        </Alert>
      ))}
    </div>
  );
};
