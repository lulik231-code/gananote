import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

const Expired = () => {
  const { signOut } = useAuth();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md text-center animate-fade-in">
        <CardHeader>
          <CardTitle className="text-2xl font-heading font-bold">החשבון ממתין לאישור</CardTitle>
          <CardDescription className="text-base">
            הגישה שלך למערכת עדיין לא הופעלה או הושעתה. אנא פנה למנהל המערכת.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={signOut} className="w-full">התנתקות</Button>
        </CardContent>
      </Card>
    </div>
  );
};

export default Expired;
