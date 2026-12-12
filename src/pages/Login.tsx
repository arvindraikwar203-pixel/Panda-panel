import { useAuth } from "../lib/AuthContext";
import { Wallet, ArrowRight } from "lucide-react";
import { Navigate } from "react-router-dom";

export default function Login() {
  const { user, login, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-red-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="min-h-screen bg-black flex items-center justify-center p-4 text-slate-200">
      <div className="w-full max-w-md bg-[#0D1425] border border-slate-800/50 rounded-[24px] p-8 shadow-xl">
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-full bg-gradient-to-br from-red-600 to-rose-600 border-2 border-white/20 flex items-center justify-center mb-3 shadow-[0_0_25px_rgba(239,68,68,0.4)] text-white font-black text-xl tracking-widest">
            PP
          </div>
          <h1 className="text-2xl font-black text-center text-red-500 uppercase tracking-tight">
            PANDA PANEL™
          </h1>
          <p className="text-center text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">
            Earn Premium Level Commissions
          </p>
        </div>

        <button
          onClick={login}
          className="w-full flex items-center justify-center gap-3 bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-400 hover:to-rose-500 text-white py-3.5 px-4 rounded-2xl font-black text-xs uppercase tracking-wider shadow-xl transition active:scale-95"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24">
            <path
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              fill="#ffffff"
            />
          </svg>
          Continue with Google
        </button>
      </div>
    </div>
  );
}
