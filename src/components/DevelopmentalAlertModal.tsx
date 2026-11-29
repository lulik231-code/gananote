import { AlertTriangle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface DevelopmentalAlertModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  childName: string;
  categoryName: string;
  onReviewDetails?: () => void;
}

export const DevelopmentalAlertModal = ({
  open,
  onOpenChange,
  childName,
  categoryName,
  onReviewDetails,
}: DevelopmentalAlertModalProps) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader className="gap-3">
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-destructive/15">
              <AlertTriangle className="h-4 w-4 text-destructive" />
            </div>
            התראה התפתחותית זוהתה
          </DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-foreground/80">
            ה-AI זיהה פער משמעותי או נסיגה התפתחותית בתחום{" "}
            <strong className="text-foreground">{categoryName}</strong> עבור{" "}
            <strong className="text-foreground">{childName}</strong>.
            <br />
            <span className="mt-2 block text-muted-foreground">
              מומלץ לעקוב מקרוב ולשקול התייעצות עם הורים או אנשי מקצוע.
            </span>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="ghost" onClick={() => onOpenChange(false)} className="text-muted-foreground">
            אישור וסגירה
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              onReviewDetails?.();
              onOpenChange(false);
            }}
          >
            סקירת פרטים
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
