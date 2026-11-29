import { useState, useCallback } from "react";
import { useAppLock } from "@/contexts/AppLockContext";
import { Shield, Fingerprint, Delete, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

const PIN_LENGTH = 4;

export const LockScreen = () => {
  const { unlock } = useAppLock();
  const { toast } = useToast();
  const [pin, setPin] = useState("");
  const [shake, setShake] = useState(false);

  const handleDigit = useCallback((digit: string) => {
    setPin((prev) => {
      if (prev.length >= PIN_LENGTH) return prev;
      const next = prev + digit;
      if (next.length === PIN_LENGTH) {
        setTimeout(() => {
          const success = unlock(next);
          if (!success) {
            setShake(true);
            setTimeout(() => setShake(false), 500);
            setPin("");
            toast({ title: "קוד שגוי", description: "נסה/נסי שוב", variant: "destructive" });
          }
        }, 100);
      }
      return next;
    });
  }, [unlock, toast]);

  const handleDelete = useCallback(() => {
    setPin((prev) => prev.slice(0, -1));
  }, []);

  const handleBiometric = useCallback(() => {
    toast({ title: "זיהוי ביומטרי", description: "זיהוי ביומטרי זמין באפליקציה המקומית בלבד (FaceID / טביעת אצבע)" });
  }, [toast]);

  const digits = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "delete"];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center">
      <div className="absolute inset-0 bg-background/60 backdrop-blur-xl" />

      <div className="relative z-10 flex flex-col items-center gap-6 rounded-2xl bg-card p-8 shadow-2xl border border-border w-[340px] max-w-[90vw]">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
          <Lock className="h-8 w-8 text-primary" />
        </div>

        <div className="text-center space-y-1">
          <h2 className="text-lg font-heading font-bold text-foreground">האפליקציה נעולה</h2>
          <p className="text-sm text-muted-foreground">הזינו קוד PIN בן 4 ספרות לגישה לנתונים פדגוגיים</p>
        </div>

        <div className={`flex gap-3 ${shake ? "animate-shake" : ""}`}>
          {Array.from({ length: PIN_LENGTH }).map((_, i) => (
            <div
              key={i}
              className={`h-4 w-4 rounded-full border-2 transition-all duration-200 ${
                i < pin.length ? "bg-primary border-primary scale-110" : "bg-transparent border-muted-foreground/40"
              }`}
            />
          ))}
        </div>

        <div className="grid grid-cols-3 gap-3 w-full max-w-[240px]">
          {digits.map((d, i) => {
            if (d === "") return <div key={i} />;
            if (d === "delete") {
              return (
                <Button
                  key={i}
                  variant="ghost"
                  className="h-14 w-full rounded-xl text-muted-foreground hover:bg-muted"
                  onClick={handleDelete}
                  disabled={pin.length === 0}
                >
                  <Delete className="h-5 w-5" />
                </Button>
              );
            }
            return (
              <Button
                key={i}
                variant="outline"
                className="h-14 w-full rounded-xl text-xl font-semibold hover:bg-primary/10 hover:text-primary hover:border-primary transition-all"
                onClick={() => handleDigit(d)}
              >
                {d}
              </Button>
            );
          })}
        </div>

        <button
          onClick={handleBiometric}
          className="flex items-center gap-2 text-sm text-muted-foreground hover:text-primary transition-colors mt-1"
        >
          <Fingerprint className="h-6 w-6" />
          <span>כניסה ביומטרית</span>
        </button>

        <div className="flex items-center gap-1.5 text-xs text-muted-foreground/60">
          <Shield className="h-3.5 w-3.5" />
          <span>נתונים מוצפנים ומופרדים באופן מאובטח</span>
        </div>
      </div>
    </div>
  );
};
