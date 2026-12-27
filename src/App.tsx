import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { PrivacyProvider } from "@/contexts/PrivacyContext";
import { AppLockProvider } from "@/contexts/AppLockContext";
import { AppLockOverlay } from "@/components/AppLockOverlay";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { PreviewBanner } from "@/components/PreviewBanner";
import Index from "./pages/Index";
import Home from "./pages/Home";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import Expired from "./pages/Expired";
import Admin from "./pages/Admin";
import Observations from "./pages/Observations";
import Reports from "./pages/Reports";
import ChildProfile from "./pages/ChildProfile";
import ParentMeetings from "./pages/ParentMeetings";
import ReadinessTracker from "./pages/ReadinessTracker";
import Deadlines from "./pages/Deadlines";
import Forms from "./pages/Forms";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

const protectedPage = (el: JSX.Element, requireAdmin = false) => (
  <ProtectedRoute requireAdmin={requireAdmin}>{el}</ProtectedRoute>
);

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <PrivacyProvider>
            <AppLockProvider>
              <PreviewBanner />
              <AppLockOverlay />
              <Routes>
                <Route path="/login" element={<Login />} />
                <Route path="/signup" element={<Signup />} />
                <Route path="/forgot-password" element={<ForgotPassword />} />
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route path="/expired" element={<Expired />} />
                <Route path="/" element={protectedPage(<Home />)} />
                <Route path="/children" element={protectedPage(<Index />)} />
                <Route path="/observations" element={protectedPage(<Observations />)} />
                <Route path="/reports" element={protectedPage(<Reports />)} />
                <Route path="/children/:id" element={protectedPage(<ChildProfile />)} />
                <Route path="/children/:id/meetings" element={protectedPage(<ParentMeetings />)} />
                <Route path="/forms" element={protectedPage(<Forms />)} />
                <Route path="/readiness" element={protectedPage(<ReadinessTracker />)} />
                <Route path="/deadlines" element={protectedPage(<Deadlines />)} />
                <Route path="/admin" element={protectedPage(<Admin />, true)} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </AppLockProvider>
          </PrivacyProvider>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
