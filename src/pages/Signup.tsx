import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { GoogleButton } from "./GoogleButton";

const Signup = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { toast } = useToast();

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName }, emailRedirectTo: window.location.origin },
    });

    if (error) {
      toast({ title: "שגיאה בהרשמה", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "ההרשמה הצליחה!", description: "נשלח אליך אימייל לאימות. בדוק את תיבת הדואר שלך." });
      navigate("/login");
    }
    setLoading(false);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md animate-fade-in">
        <CardHeader className="text-center">
          <CardTitle className="text-3xl font-heading font-bold">Gananote</CardTitle>
          <CardDescription className="text-base">יצירת חשבון חדש</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSignup} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="fullName">שם מלא</Label>
              <Input id="fullName" type="text" placeholder="שם מלא" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">אימייל</Label>
              <Input id="email" type="email" placeholder="your@email.com" value={email} onChange={(e) => setEmail(e.target.value)} required dir="ltr" className="text-left" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">סיסמה</Label>
              <Input id="password" type="password" placeholder="לפחות 6 תווים" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} dir="ltr" className="text-left" />
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? "יוצר חשבון..." : "הרשמה"}
            </Button>
          </form>
          <div className="my-4 flex items-center gap-3 text-xs text-muted-foreground">
            <div className="h-px flex-1 bg-border" />
            או
            <div className="h-px flex-1 bg-border" />
          </div>
          <GoogleButton label="הרשמה עם Google" />
          <div className="mt-4 text-center text-sm text-muted-foreground">
            <span>כבר יש לך חשבון? </span>
            <Link to="/login" className="text-primary hover:underline font-medium">כניסה</Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default Signup;
