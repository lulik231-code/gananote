import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AppLayout } from "@/components/AppLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Shield, Users, Eye, Bell, CheckCircle2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";

interface AdminUser {
  user_id: string;
  full_name: string | null;
  email: string | null;
  is_active: boolean;
  created_at: string;
  childCount: number;
  observationCount: number;
}

interface AdminNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  is_read: boolean;
  related_user_id: string | null;
  created_at: string;
}

const Admin = () => {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const { toast } = useToast();

  const fetchUsers = async () => {
    setLoading(true);
    const { data: profiles } = await supabase.from("profiles").select("*").order("created_at", { ascending: false });

    if (!profiles) {
      setLoading(false);
      return;
    }

    const usersWithCounts: AdminUser[] = await Promise.all(
      profiles.map(async (p) => {
        const [childRes, obsRes] = await Promise.all([
          supabase.from("children_identity" as any).select("id", { count: "exact", head: true }).eq("user_id", p.user_id),
          supabase.from("pedagogical_logs" as any).select("id", { count: "exact", head: true }).eq("user_id", p.user_id),
        ]);
        return {
          user_id: p.user_id,
          full_name: p.full_name,
          email: p.email,
          is_active: p.is_active,
          created_at: p.created_at,
          childCount: childRes.count || 0,
          observationCount: obsRes.count || 0,
        };
      })
    );

    setUsers(usersWithCounts);
    setLoading(false);
  };

  const fetchNotifications = async () => {
    const { data } = await supabase
      .from("admin_notifications")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(20);
    if (data) setNotifications(data as AdminNotification[]);
  };

  useEffect(() => {
    fetchUsers();
    fetchNotifications();
  }, []);

  const markAsRead = async (id: string) => {
    await supabase.from("admin_notifications").update({ is_read: true }).eq("id", id);
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
  };

  const toggleActive = async (userId: string, currentStatus: boolean) => {
    const { error } = await supabase.from("profiles").update({ is_active: !currentStatus }).eq("user_id", userId);

    if (error) {
      toast({ title: "שגיאה", description: error.message, variant: "destructive" });
    } else {
      setUsers((prev) => prev.map((u) => (u.user_id === userId ? { ...u, is_active: !currentStatus } : u)));
      toast({ title: "עודכן!", description: "הסטטוס שונה בהצלחה." });
    }
  };

  const unread = notifications.filter((n) => !n.is_read);

  return (
    <AppLayout>
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <Shield className="h-6 w-6" strokeWidth={1.5} />
          <h1 className="text-2xl font-heading font-bold">ניהול</h1>
        </div>

        {users.some((u) => !u.is_active) && (
          <Card className="border-gold">
            <CardHeader className="pb-2">
              <CardTitle className="text-lg">ממתינות לאישור או מושעות ({users.filter((u) => !u.is_active).length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {users
                .filter((u) => !u.is_active)
                .map((u) => (
                  <div key={u.user_id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
                    <div>
                      <p className="font-medium">{u.full_name || "-"}</p>
                      <p className="text-sm text-muted-foreground" dir="ltr">{u.email}</p>
                      <p className="text-xs text-muted-foreground">
                        נרשמה ב-{new Date(u.created_at).toLocaleDateString("he-IL")}
                      </p>
                    </div>
                    <Button className="h-11" onClick={() => toggleActive(u.user_id, u.is_active)}>
                      אישור והפעלה
                    </Button>
                  </div>
                ))}
            </CardContent>
          </Card>
        )}

        {unread.length > 0 && (
          <Card className="border-gold bg-accent/40">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Bell className="h-5 w-5 text-primary" />
                התראות ({unread.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {unread.map((n) => (
                <div key={n.id} className="flex items-start justify-between gap-3 rounded-lg border bg-card p-3">
                  <div className="flex-1">
                    <p className="text-sm font-medium">{n.title}</p>
                    <p className="text-sm text-muted-foreground">{n.message}</p>
                    <p className="text-xs text-muted-foreground mt-1">{new Date(n.created_at).toLocaleString("he-IL")}</p>
                  </div>
                  <Button className="h-11" variant="outline" onClick={() => markAsRead(n.id)}>
                    <CheckCircle2 className="h-4 w-4 ml-1" />
                    סמן כנקרא
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card>
            <CardContent className="flex items-center gap-3 py-4">
              <Users className="h-8 w-8 text-primary" />
              <div>
                <p className="text-2xl font-bold">{users.length}</p>
                <p className="text-sm text-muted-foreground">משתמשים</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center gap-3 py-4">
              <Eye className="h-8 w-8 text-primary" />
              <div>
                <p className="text-2xl font-bold">{users.filter((u) => u.is_active).length}</p>
                <p className="text-sm text-muted-foreground">פעילים</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center gap-3 py-4">
              <Users className="h-8 w-8 text-muted-foreground" />
              <div>
                <p className="text-2xl font-bold">{users.reduce((acc, u) => acc + u.childCount, 0)}</p>
                <p className="text-sm text-muted-foreground">ילדים במערכת</p>
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>ניהול משתמשים</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex justify-center py-8">
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>שם</TableHead>
                      <TableHead>אימייל</TableHead>
                      <TableHead>תאריך הצטרפות</TableHead>
                      <TableHead>ילדים</TableHead>
                      <TableHead>תצפיות</TableHead>
                      <TableHead>סטטוס</TableHead>
                      <TableHead>פעולות</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {users.map((u) => (
                      <TableRow key={u.user_id}>
                        <TableCell className="font-medium">{u.full_name || "-"}</TableCell>
                        <TableCell dir="ltr" className="text-left">{u.email}</TableCell>
                        <TableCell>{new Date(u.created_at).toLocaleDateString("he-IL")}</TableCell>
                        <TableCell>{u.childCount}</TableCell>
                        <TableCell>{u.observationCount}</TableCell>
                        <TableCell>
                          <Badge variant={u.is_active ? "default" : "destructive"}>{u.is_active ? "פעיל" : "מושעה"}</Badge>
                        </TableCell>
                        <TableCell>
                          <Switch checked={u.is_active} onCheckedChange={() => toggleActive(u.user_id, u.is_active)} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AppLayout>
  );
};

export default Admin;
