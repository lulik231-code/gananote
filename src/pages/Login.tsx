import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Illustration } from "@/components/Illustration";
import { useToast } from "@/hooks/use-toast";
import { GoogleButton } from "./GoogleButton";

const Login = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { toast } = useToast();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    const { error } = await supabase.auth.signInWithPassword({ email, password });

    if (error) {
      toast({
        title: "שגיאה בכניסה",
        description: error.message === "Invalid login credentials" ? "אימייל או סיסמה לא נכונים" : error.message,
        variant: "destructive",
      });
    } else {
      navigate("/");
    }
    setLoading(false);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md animate-fade-in">
        <CardHeader className="text-center">
          <Illustration name="login" className="mx-auto h-32 w-auto" />
          <CardTitle className="text-3xl font-heading font-bold">Gananote</CardTitle>
          <CardDescription className="text-base">כניסה למערכת</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">אימייל</Label>
              <Input id="email" type="email" placeholder="your@email.com" value={email} onChange={(e) => setEmail(e.target.value)} required dir="ltr" className="text-left" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">סיסמה</Label>
              <Input id="password" type="password" placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} required dir="ltr" className="text-left" />
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? "מתחבר..." : "כניסה"}
            </Button>
          </form>
          <div className="my-4 flex items-center gap-3 text-xs text-muted-foreground">
            <div className="h-px flex-1 bg-border" />
            או
            <div className="h-px flex-1 bg-border" />
          </div>
          <GoogleButton label="כניסה עם Google" />
          <div className="mt-4 text-center text-sm text-muted-foreground">
            <span>אין לך חשבון? </span>
            <Link to="/signup" className="text-primary hover:underline font-medium">הרשמה</Link>
          </div>
          <div className="mt-2 text-center text-sm">
            <Link to="/forgot-password" className="text-muted-foreground hover:text-primary">שכחתי סיסמה</Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default Login;
