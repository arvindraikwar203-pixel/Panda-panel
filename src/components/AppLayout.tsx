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
    { name: "Add Bank", href: "/bank-accounts", icon: Landmark },
    { name: "Referrals", href: "/dashboard", icon: Users },
    { name: "Control", href: "/admin", icon: Monitor, hide: user?.role !== "admin" },
    { name: "Profile", href: "/dashboard", icon: UserIcon },
  ].filter(i => !i.hide);

  return (
    <div className="min-h-screen bg-black flex justify-center text-slate-200 font-sans selection:bg-red-500/30 selection:text-red-400">
      <div className="w-full max-w-md bg-black min-h-screen relative flex flex-col border-x border-slate-900/40 shadow-[0_0_50px_rgba(0,0,0,0.8)]">
        <header className="flex items-center justify-between px-4 py-3 border-b border-slate-900/50 z-10 bg-black/90 backdrop-blur-xl sticky top-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full flex items-center justify-center bg-gradient-to-br from-red-600 to-rose-600 border-2 border-white/20 shadow-[0_0_15px_rgba(239,68,68,0.3)] text-white font-black text-xs tracking-widest shrink-0">
              PP
            </div>
            <span className="font-black text-lg tracking-tighter uppercase text-red-500 leading-none">
              PANDA PANEL™
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" className="w-9 h-9 bg-slate-900/50 border border-slate-800 rounded-xl flex items-center justify-center text-red-500 hover:bg-slate-900 transition">
              <HelpCircle className="w-4 h-4" />
            </button>
            <button type="button" className="w-9 h-9 bg-slate-900/50 border border-slate-800 rounded-xl flex items-center justify-center text-red-500 hover:bg-slate-900 transition relative">
              <Bell className="w-4 h-4" />
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 bg-red-500 rounded-full animate-ping" />
            </button>
            <button type="button" className="w-9 h-9 bg-slate-900/50 border border-slate-800 rounded-xl flex items-center justify-center text-red-500 hover:bg-slate-900 transition">
              <UserIcon className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto pb-24 custom-scrollbar">
          {children}
        </main>

        <nav className="absolute bottom-0 w-full bg-slate-950/95 backdrop-blur-md border-t border-slate-900 flex justify-around items-center py-2 px-4 z-50">
          {navItems.map((item) => {
            const isActive = location.pathname === item.href;
            return (
              <Link key={item.name} to={item.href} className="flex flex-col items-center gap-1 w-16">
                <item.icon className={cn("w-5 h-5 transition-colors", isActive ? "text-red-400" : "text-slate-500 hover:text-slate-300")} />
                <span className={cn("text-[10px] font-bold transition-colors", isActive ? "text-red-400" : "text-slate-500 hover:text-slate-300")}>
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
