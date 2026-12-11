import { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../lib/AuthContext";
import { Home, Landmark, Users, Monitor, User as UserIcon, HelpCircle, Bell } from "lucide-react";
import { cn } from "../lib/utils";

export default function AppLayout({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();

  const navItems = [
    { name: "Home", href: "/dashboard", icon: Home },
    { name: "Payees", href: "/bank-accounts", icon: Landmark },
    { name: "Referrals", href: "/dashboard", icon: Users },
    { name: "Control", href: "/admin", icon: Monitor, hide: user?.role !== "admin" },
    { name: "Profile", href: "/dashboard", icon: UserIcon },
  ].filter(i => !i.hide);

  return (
    <div className="min-h-screen bg-[#0B0E11] flex justify-center text-[#EAECEF] font-sans selection:bg-[#FCD535]/20">
      <div className="w-full max-w-2xl bg-[#0B0E11] min-h-screen relative flex flex-col border-x border-[#2B3139]">
        <header className="flex items-center justify-between px-4 py-3 border-b border-[#2B3139] z-10 bg-[#0B0E11] sticky top-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg border border-[#FCD535]/30 flex items-center justify-center bg-[#161A1E] text-[#FCD535] font-bold text-xs tracking-wider shrink-0">
              PP
            </div>
            <span className="text-[#EAECEF] font-bold text-base tracking-tight">PANDA PANEL</span>
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#FCD535]/15 text-[#FCD535] border border-[#FCD535]/30">
              PRO
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="w-9 h-9 bg-[#161A1E] border border-[#2B3139] rounded-lg flex items-center justify-center text-[#848E9C] hover:text-[#EAECEF]">
              <HelpCircle className="w-4 h-4" />
            </button>
            <button type="button" className="w-9 h-9 bg-[#161A1E] border border-[#2B3139] rounded-lg flex items-center justify-center text-[#848E9C] hover:text-[#EAECEF] relative">
              <Bell className="w-4 h-4" />
              <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-[#FCD535] rounded-full" />
            </button>
            <button type="button" className="w-9 h-9 bg-[#161A1E] border border-[#2B3139] rounded-lg flex items-center justify-center text-[#848E9C] hover:text-[#EAECEF]">
              <UserIcon className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto pb-24 custom-scrollbar">
          {children}
        </main>

        <nav className="absolute bottom-0 w-full bg-[#161A1E] border-t border-[#2B3139] flex justify-around items-center py-2.5 px-2 z-50">
          {navItems.map((item) => {
            const isActive = location.pathname === item.href;
            return (
              <Link key={item.name} to={item.href} className="flex flex-col items-center gap-1 w-16">
                <item.icon className={cn("w-4 h-4 transition-colors", isActive ? "text-[#FCD535]" : "text-[#848E9C]")} />
                <span className={cn("text-[10px] font-semibold transition-colors", isActive ? "text-[#FCD535]" : "text-[#848E9C]")}>
                  {item.name}
                </span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
