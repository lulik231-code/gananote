import { Link, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { usePrivacy } from "@/contexts/PrivacyContext";
import { useAppLock } from "@/contexts/AppLockContext";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Home, Users, PenLine, FileText, LogOut, Shield, GraduationCap, ShieldCheck, Lock, KeyRound, CalendarDays, ClipboardList, MoreHorizontal } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

// Five main areas. Reports, readiness and admin live under "more".
const navItems = [
  { to: "/", label: "בית", icon: Home },
  { to: "/children", label: "ילדים", icon: Users },
  { to: "/observations", label: "תיעוד", icon: PenLine },
  { to: "/forms", label: "טפסים", icon: ClipboardList },
  { to: "/deadlines", label: "יומן", icon: CalendarDays },
];

const moreNavItems = [
  { to: "/reports", label: "דוחות", icon: FileText },
  { to: "/readiness", label: "מוכנות לכיתה א׳", icon: GraduationCap },
];

const adminNavItems = [{ to: "/admin", label: "ניהול", icon: Shield }];

const isActivePath = (path: string, to: string) => (to === "/" ? path === "/" : path === to || path.startsWith(to + "/"));

export const AppLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { profile, isAdmin, signOut } = useAuth();
  const { privacyMode, togglePrivacyMode } = usePrivacy();
  const { pinSet, setPin, lock, clearPin } = useAppLock();
  const location = useLocation();
  const { toast } = useToast();

  const [pinDialogOpen, setPinDialogOpen] = useState(false);
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");

  const moreNav = isAdmin ? [...moreNavItems, ...adminNavItems] : moreNavItems;
  const allNav = [...navItems, ...moreNav];

  const handleSetPin = () => {
    if (newPin.length !== 4 || !/^\d{4}$/.test(newPin)) {
      toast({ title: "שגיאה", description: "הקוד חייב להיות 4 ספרות", variant: "destructive" });
      return;
    }
    if (newPin !== confirmPin) {
      toast({ title: "שגיאה", description: "הקודים לא תואמים", variant: "destructive" });
      return;
    }
    setPin(newPin);
    setNewPin("");
    setConfirmPin("");
    setPinDialogOpen(false);
    toast({ title: "קוד PIN נקבע!", description: "האפליקציה תינעל אוטומטית אחרי 5 דקות חוסר פעילות" });
  };

  const handleClearPin = () => {
    clearPin();
    toast({ title: "קוד PIN הוסר", description: "נעילה אוטומטית בוטלה" });
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-50 border-b border-foreground/20 bg-card">
        <div className="container flex h-14 items-center justify-between px-4">
          <div className="flex items-center gap-3">
            <Link to="/" className="text-xl font-heading font-bold text-primary flex items-center gap-1.5">
              Gananote
              <Tooltip>
                <TooltipTrigger asChild>
                  <Lock className="h-4 w-4 text-muted-foreground hover:text-primary transition-colors cursor-help" />
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <p className="text-xs">הנתונים מוצפנים ומופרדים באופן מאובטח</p>
                </TooltipContent>
              </Tooltip>
            </Link>
          </div>
          <div className="flex items-center gap-3">
            {pinSet ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={lock}>
                    <KeyRound className="h-4 w-4 text-primary" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <p className="text-xs">נעל עכשיו</p>
                </TooltipContent>
              </Tooltip>
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setPinDialogOpen(true)}>
                    <KeyRound className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <p className="text-xs">הגדר קוד PIN</p>
                </TooltipContent>
              </Tooltip>
            )}

            <div className="flex items-center gap-1.5">
              <ShieldCheck className={`h-4 w-4 transition-colors ${privacyMode ? "text-primary" : "text-muted-foreground"}`} />
              <Switch checked={privacyMode} onCheckedChange={togglePrivacyMode} aria-label="מצב פרטיות" />
              <span className="text-xs text-muted-foreground hidden sm:inline">פרטיות</span>
            </div>

            <span className="text-sm text-muted-foreground hidden sm:inline">
              {profile?.full_name || profile?.email}
            </span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="עוד">
                  <MoreHorizontal className="h-5 w-5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {moreNav.map((item) => {
                  const Icon = item.icon;
                  return (
                    <DropdownMenuItem key={item.to} asChild className="min-h-[44px] gap-2">
                      <Link to={item.to}>
                        <Icon className="h-4 w-4" />
                        {item.label}
                      </Link>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="ghost" size="icon" className="h-11 w-11" onClick={signOut} title="התנתקות" aria-label="התנתקות">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      <Dialog open={pinDialogOpen} onOpenChange={setPinDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-primary" />
              {pinSet ? "ניהול קוד PIN" : "הגדרת קוד PIN"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              הגדר קוד PIN בן 4 ספרות. האפליקציה תינעל אוטומטית אחרי 5 דקות חוסר פעילות.
            </p>
            <div className="space-y-2">
              <Label>קוד PIN חדש</Label>
              <Input
                type="password"
                inputMode="numeric"
                maxLength={4}
                placeholder="••••"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                dir="ltr"
                className="text-center text-lg tracking-widest"
              />
            </div>
            <div className="space-y-2">
              <Label>אימות קוד PIN</Label>
              <Input
                type="password"
                inputMode="numeric"
                maxLength={4}
                placeholder="••••"
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                dir="ltr"
                className="text-center text-lg tracking-widest"
              />
            </div>
            <Button onClick={handleSetPin} className="w-full">שמור קוד PIN</Button>
            {pinSet && (
              <Button variant="outline" onClick={handleClearPin} className="w-full text-destructive hover:text-destructive">
                הסר קוד PIN
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <main className="flex-1 container px-4 py-6 pb-28 md:pb-6 md:pr-64">{children}</main>

      {location.pathname !== "/observations" && (
        <Link
          to="/observations"
          aria-label="תיעוד מהיר"
          className="fixed bottom-20 left-4 z-40 flex h-14 w-14 items-center justify-center rounded-full border-2 border-foreground bg-gold text-foreground shadow-md md:bottom-6"
        >
          <PenLine className="h-6 w-6" />
        </Link>
      )}

      <nav className="sticky bottom-0 z-40 border-t border-foreground/20 bg-card md:hidden" aria-label="ניווט ראשי">
        <div className="grid grid-cols-5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isActivePath(location.pathname, item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-sm transition-colors ${
                  active ? "bg-accent font-semibold text-foreground" : "text-muted-foreground"
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={1.5} />
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>

      <nav className="fixed right-0 top-14 hidden h-[calc(100vh-3.5rem)] w-56 border-l bg-card/50 p-4 md:block">
        <div className="flex flex-col gap-1">
          {allNav.map((item) => {
            const Icon = item.icon;
            const active = isActivePath(location.pathname, item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors ${
                  active
                    ? "bg-accent text-foreground font-semibold"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
