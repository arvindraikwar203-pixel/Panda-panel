import { apiFetch } from "../lib/api";
import React, { useState } from "react";
import { Eye, EyeOff, UserPlus, LogIn, Key, Phone, Mail, Smartphone, ShieldCheck, ArrowLeft } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

interface AuthScreensProps {
  onLoginSuccess: (token: string, user: { id: string; username: string; role: "user" | "admin" }) => void;
  adminAutoToggle: () => void;
  showAdminGate?: boolean;
}

export default function AuthScreens({ onLoginSuccess }: AuthScreensProps) {
  const [screen, setScreen] = useState<"login" | "register" | "forgot" | "otp">("login");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showPass, setShowPass] = useState(false);

  // Form Fields
  const [username, setUsername] = useState("");
  const [mobile, setMobile] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [referralCode, setReferralCode] = useState(() => localStorage.getItem("panda_ref_fill") || "");
  const [otpCode, setOtpCode] = useState("");
  const [forgotIdentifier, setForgotIdentifier] = useState("");

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const response = await apiFetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password })
      });

      const contentType = response.headers.get("content-type");
      if (contentType && !contentType.includes("application/json")) {
        const text = await response.text();
        console.error("Login response was not JSON:", text.substring(0, 200));
        throw new Error("Network error. Please refresh the page and try again.");
      }

      const data = await response.json();
      if (!response.ok) {
        if (data.error === "DEVICE_BANNED" || data.error === "ACCOUNT_BANNED" || (data.message || "").includes("banned")) {
          localStorage.setItem("panda_panel_banned", "true");
          window.location.reload();
          return;
        }
        throw new Error(data.message || data.error || "Login failed");
      }
      onLoginSuccess(data.token, data.user);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    if (password !== confirmPassword) {
      setError("Passwords do not match");
      setLoading(false);
      return;
    }

    try {
      const response = await apiFetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, mobile, email, password, referralCode })
      });

      const contentType = response.headers.get("content-type");
      if (contentType && !contentType.includes("application/json")) {
        const text = await response.text();
        console.error("Register response was not JSON:", text.substring(0, 200));
        throw new Error("Network error. Please refresh the page and try again.");
      }

      const data = await response.json();
      if (!response.ok) {
        if (data.error === "DEVICE_BANNED" || data.error === "ACCOUNT_BANNED" || (data.message || "").includes("banned")) {
          localStorage.setItem("panda_panel_banned", "true");
          window.location.reload();
          return;
        }
        throw new Error(data.error || "Registration failed");
      }
      setSuccess("Account registered. Initializing session...");
      setTimeout(() => {
        onLoginSuccess(data.token, data.user);
      }, 1000);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotIdentifier) {
      setError("Please enter your registered Mobile Number or Email");
      return;
    }
    setError(null);
    setScreen("otp");
  };

  const handleOtpVerify = (e: React.FormEvent) => {
    e.preventDefault();
    if (otpCode.length < 4) {
      setError("Please enter a valid 4-digit code");
      return;
    }
    setError(null);
    setSuccess("OTP Verified. Password reset ready.");
    setTimeout(() => {
      setSuccess(null);
      setScreen("login");
      setPassword("user123");
      setError("Demo reset helper: Password updated to 'user123'");
    }, 1200);
  };

  return (
    <div className="w-full max-w-md mx-auto py-4 flex flex-col justify-center select-none">
      {/* Brand Header matching Dashboard */}
      <div className="flex flex-col items-center text-center mb-6">
        <div className="w-14 h-14 rounded-full bg-gradient-to-br from-red-600 to-rose-600 border-2 border-white/20 flex items-center justify-center mb-3 shadow-[0_0_25px_rgba(239,68,68,0.4)] text-white font-black text-xl tracking-widest">
          PP
        </div>
        <h1 className="text-2xl font-black text-red-500 tracking-tight uppercase">
          PANDA PANEL™
        </h1>
        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">
          Earn Premium Level Commissions
        </p>
      </div>

      {/* Mode Switcher Bar */}
      {(screen === "login" || screen === "register") && (
        <div className="grid grid-cols-2 gap-1.5 p-1.5 bg-[#05070D] border border-slate-800/60 rounded-2xl mb-4">
          <button
            type="button"
            onClick={() => { setError(null); setSuccess(null); setScreen("login"); }}
            className={`py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition ${
              screen === "login"
                ? "bg-gradient-to-r from-red-500 to-rose-600 text-white shadow-lg shadow-red-500/10"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => { setError(null); setSuccess(null); setScreen("register"); }}
            className={`py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition ${
              screen === "register"
                ? "bg-gradient-to-r from-red-500 to-rose-600 text-white shadow-lg shadow-red-500/10"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Create Account
          </button>
        </div>
      )}

      <AnimatePresence mode="wait">
        {screen === "login" && (
          <motion.div
            key="login"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="bg-[#0D1425] border border-slate-800/50 p-6 rounded-[24px] shadow-xl space-y-5"
          >
            <div className="flex items-center justify-between border-b border-slate-800/60 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#05070D] border border-slate-800 text-red-500 shrink-0">
                  <LogIn className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-black text-slate-100 uppercase tracking-wide">Account Sign In</h2>
                  <p className="text-[10px] text-slate-400 font-bold uppercase">Access your Panda Panel wallet</p>
                </div>
              </div>
              <ShieldCheck className="w-4 h-4 text-green-500" />
            </div>

            {error && <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-xs font-bold">{error}</div>}
            {success && <div className="p-3 bg-green-500/10 border border-green-500/20 rounded-xl text-green-300 text-xs font-bold">{success}</div>}

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1.5">
                  Username or Mobile
                </label>
                <div className="relative flex items-center bg-[#05070D] border border-slate-800 focus-within:border-red-500/40 rounded-xl transition">
                  <Smartphone className="w-4 h-4 text-slate-500 ml-3.5 shrink-0" />
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Enter username or mobile"
                    className="w-full bg-transparent py-2.5 px-3 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none font-semibold"
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center mb-1.5">
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => { setError(null); setScreen("forgot"); }}
                    className="text-[10px] text-red-500 hover:text-red-400 font-black uppercase tracking-wider"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative flex items-center bg-[#05070D] border border-slate-800 focus-within:border-red-500/40 rounded-xl transition">
                  <Key className="w-4 h-4 text-slate-500 ml-3.5 shrink-0" />
                  <input
                    type={showPass ? "text" : "password"}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full bg-transparent py-2.5 pl-3 pr-10 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none font-semibold"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    className="absolute right-3 text-slate-500 hover:text-slate-200 transition"
                    aria-label="Toggle password visibility"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-400 hover:to-rose-500 active:scale-95 text-white font-black py-3.5 px-4 rounded-2xl shadow-xl transition text-xs uppercase tracking-wider disabled:opacity-60"
              >
                {loading ? "Authenticating..." : "Log In"}
              </button>
            </form>
          </motion.div>
        )}

        {screen === "register" && (
          <motion.div
            key="register"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="bg-[#0D1425] border border-slate-800/50 p-6 rounded-[24px] shadow-xl space-y-4"
          >
            <div className="flex items-center gap-3 border-b border-slate-800/60 pb-4">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#05070D] border border-slate-800 text-red-500 shrink-0">
                <UserPlus className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-black text-slate-100 uppercase tracking-wide">Register Account</h2>
                <p className="text-[10px] text-slate-400 font-bold uppercase">Create your Panda Panel account</p>
              </div>
            </div>

            {error && <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-xs font-bold">{error}</div>}
            {success && <div className="p-3 bg-green-500/10 border border-green-500/20 rounded-xl text-green-300 text-xs font-bold">{success}</div>}

            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Username</label>
                <div className="relative flex items-center bg-[#05070D] border border-slate-800 focus-within:border-red-500/40 rounded-xl transition">
                  <UserPlus className="w-4 h-4 text-slate-500 ml-3.5 shrink-0" />
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Choose username"
                    className="w-full bg-transparent py-2.5 px-3 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none font-semibold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Mobile Number</label>
                <div className="relative flex items-center bg-[#05070D] border border-slate-800 focus-within:border-red-500/40 rounded-xl transition">
                  <Smartphone className="w-4 h-4 text-slate-500 ml-3.5 shrink-0" />
                  <input
                    type="tel"
                    required
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full bg-transparent py-2.5 px-3 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none font-mono tabular-nums font-semibold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Email Address (Optional)</label>
                <div className="relative flex items-center bg-[#05070D] border border-slate-800 focus-within:border-red-500/40 rounded-xl transition">
                  <Mail className="w-4 h-4 text-slate-500 ml-3.5 shrink-0" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@domain.com"
                    className="w-full bg-transparent py-2.5 px-3 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Password</label>
                  <div className="relative flex items-center bg-[#05070D] border border-slate-800 focus-within:border-red-500/40 rounded-xl transition">
                    <Key className="w-4 h-4 text-slate-500 ml-3 shrink-0" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password"
                      className="w-full bg-transparent py-2.5 px-2.5 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none font-semibold"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Confirm</label>
                  <div className="relative flex items-center bg-[#05070D] border border-slate-800 focus-within:border-red-500/40 rounded-xl transition">
                    <Key className="w-4 h-4 text-slate-500 ml-3 shrink-0" />
                    <input
                      type="password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Confirm"
                      className="w-full bg-transparent py-2.5 px-2.5 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none font-semibold"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Referral Code (Optional)</label>
                <div className="relative flex items-center bg-[#05070D] border border-slate-800 focus-within:border-red-500/40 rounded-xl transition">
                  <span className="text-xs font-black text-slate-500 ml-3.5">#</span>
                  <input
                    type="text"
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value)}
                    placeholder="INVITE CODE"
                    className="w-full bg-transparent py-2.5 px-3 text-xs text-red-400 placeholder:text-slate-600 focus:outline-none uppercase font-mono tracking-wider font-black"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-400 hover:to-rose-500 active:scale-95 text-white font-black py-3.5 px-4 rounded-2xl shadow-xl transition text-xs uppercase tracking-wider disabled:opacity-60"
              >
                {loading ? "Registering..." : "Create Account"}
              </button>
            </form>
          </motion.div>
        )}

        {screen === "forgot" && (
          <motion.div
            key="forgot"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="bg-[#0D1425] border border-slate-800/50 p-6 rounded-[24px] shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-800/60 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#05070D] border border-slate-800 text-red-500 shrink-0">
                  <Key className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-black text-slate-100 uppercase tracking-wide">Reset Password</h2>
                  <p className="text-[10px] text-slate-400 font-bold uppercase">Verify mobile or email identity</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setError(null); setScreen("login"); }}
                className="text-[10px] font-black uppercase tracking-wider text-slate-400 hover:text-slate-200 flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </button>
            </div>

            {error && <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-xs font-bold">{error}</div>}

            <form onSubmit={handleForgotSubmit} className="space-y-4">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1.5">
                  Registered Mobile / Email
                </label>
                <div className="relative flex items-center bg-[#05070D] border border-slate-800 focus-within:border-red-500/40 rounded-xl transition">
                  <Smartphone className="w-4 h-4 text-slate-500 ml-3.5 shrink-0" />
                  <input
                    type="text"
                    required
                    value={forgotIdentifier}
                    onChange={(e) => setForgotIdentifier(e.target.value)}
                    placeholder="Enter mobile or email"
                    className="w-full bg-transparent py-2.5 px-3 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none font-semibold"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-400 hover:to-rose-500 active:scale-95 text-white font-black py-3.5 px-4 rounded-2xl shadow-xl transition text-xs uppercase tracking-wider"
              >
                Send Verification Code
              </button>
            </form>
          </motion.div>
        )}

        {screen === "otp" && (
          <motion.div
            key="otp"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="bg-[#0D1425] border border-slate-800/50 p-6 rounded-[24px] shadow-xl space-y-4"
          >
            <div className="flex items-center gap-3 border-b border-slate-800/60 pb-4">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#05070D] border border-slate-800 text-red-500 shrink-0">
                <Phone className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-black text-slate-100 uppercase tracking-wide">OTP Verification</h2>
                <p className="text-[10px] text-slate-400 font-bold uppercase">Enter the 4-digit security code</p>
              </div>
            </div>

            {error && <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-xs font-bold">{error}</div>}
            {success && <div className="p-3 bg-green-500/10 border border-green-500/20 rounded-xl text-green-300 text-xs font-bold">{success}</div>}

            <form onSubmit={handleOtpVerify} className="space-y-4">
              <div className="flex justify-center">
                <input
                  type="text"
                  required
                  maxLength={4}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="0000"
                  className="w-36 bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl text-center px-4 py-3 text-lg tracking-[10px] font-mono font-black text-red-400 outline-none transition tabular-nums"
                />
              </div>

              <button
                type="submit"
                className="w-full bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-400 hover:to-rose-500 active:scale-95 text-white font-black py-3.5 px-4 rounded-2xl shadow-xl transition text-xs uppercase tracking-wider"
              >
                Verify Code
              </button>
            </form>

            <div className="flex items-center justify-between pt-2 border-t border-slate-800/60">
              <button
                type="button"
                onClick={() => setError("Code resent. Enter any 4 digits to verify.")}
                className="text-[10px] text-red-500 hover:text-red-400 font-black uppercase tracking-wider"
              >
                Resend Code
              </button>
              <button
                type="button"
                onClick={() => setScreen("login")}
                className="text-[10px] text-slate-400 hover:text-slate-200 font-black uppercase tracking-wider"
              >
                Cancel
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
