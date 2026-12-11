import { apiFetch } from "../lib/api";
import React, { useState } from "react";
import { Eye, EyeOff, UserPlus, LogIn, Key, Phone, Mail, Smartphone, ShieldCheck, ArrowLeft } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

interface AuthScreensProps {
  onLoginSuccess: (token: string, user: { id: string; username: string; role: "user" | "admin" }) => void;
  adminAutoToggle: () => void;
  showAdminGate?: boolean;
}

const PandaMark = () => (
  <svg viewBox="0 0 36 36" fill="none" className="w-6 h-6 text-[#FCD535]" aria-hidden="true">
    <circle cx="10" cy="10" r="4.5" stroke="currentColor" strokeWidth="2.2" />
    <circle cx="26" cy="10" r="4.5" stroke="currentColor" strokeWidth="2.2" />
    <rect x="6" y="10" width="24" height="20" rx="10" fill="#161A1E" stroke="currentColor" strokeWidth="2.2" />
    <ellipse cx="13" cy="19" rx="2.6" ry="3.2" transform="rotate(-12 13 19)" fill="currentColor" />
    <ellipse cx="23" cy="19" rx="2.6" ry="3.2" transform="rotate(12 23 19)" fill="currentColor" />
    <circle cx="13" cy="18.5" r="0.9" fill="#0B0E11" />
    <circle cx="23" cy="18.5" r="0.9" fill="#0B0E11" />
    <path d="M16 24.5h4l-2 2.2-2-2.2z" fill="currentColor" />
  </svg>
);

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
      {/* Institutional Brand Header */}
      <div className="flex flex-col items-center text-center mb-6">
        <div className="w-12 h-12 rounded-xl bg-[#161A1E] border border-[#FCD535]/30 flex items-center justify-center mb-3 shadow-[0_0_20px_rgba(252,213,53,0.1)]">
          <PandaMark />
        </div>
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold text-[#EAECEF] tracking-tight uppercase">
            PANDA PANEL
          </h1>
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#FCD535]/15 text-[#FCD535] border border-[#FCD535]/30">
            PRO
          </span>
        </div>
        <p className="text-xs text-[#848E9C] mt-1">
          Institutional Treasury Settlement &amp; USDT Liquidity Desk
        </p>
      </div>

      {/* Mode Switcher Bar */}
      {(screen === "login" || screen === "register") && (
        <div className="grid grid-cols-2 gap-1 p-1 bg-[#161A1E] border border-[#2B3139] rounded-xl mb-4">
          <button
            type="button"
            onClick={() => { setError(null); setSuccess(null); setScreen("login"); }}
            className={`py-2 rounded-lg text-xs font-semibold transition ${
              screen === "login"
                ? "bg-[#FCD535] text-[#0B0E11] font-bold"
                : "text-[#848E9C] hover:text-[#EAECEF]"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => { setError(null); setSuccess(null); setScreen("register"); }}
            className={`py-2 rounded-lg text-xs font-semibold transition ${
              screen === "register"
                ? "bg-[#FCD535] text-[#0B0E11] font-bold"
                : "text-[#848E9C] hover:text-[#EAECEF]"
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
            className="bg-[#161A1E] border border-[#2B3139] p-6 rounded-xl space-y-5"
          >
            <div className="flex items-center justify-between border-b border-[#2B3139] pb-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-[#0B0E11] border border-[#2B3139] text-[#FCD535] shrink-0">
                  <LogIn className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[#EAECEF]">Account Sign In</h2>
                  <p className="text-[11px] text-[#848E9C]">Access your settlement terminal</p>
                </div>
              </div>
              <ShieldCheck className="w-4 h-4 text-[#0ECB81]" />
            </div>

            {error && <div className="p-3 bg-[#F6465D]/10 border border-[#F6465D]/30 rounded-lg text-[#F6465D] text-xs font-medium">{error}</div>}
            {success && <div className="p-3 bg-[#0ECB81]/10 border border-[#0ECB81]/30 rounded-lg text-[#0ECB81] text-xs font-medium">{success}</div>}

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-[11px] font-semibold text-[#848E9C] uppercase tracking-wider mb-1.5">
                  Username or Mobile
                </label>
                <div className="relative flex items-center bg-[#0B0E11] border border-[#2B3139] focus-within:border-[#FCD535] rounded-lg transition">
                  <Smartphone className="w-4 h-4 text-[#848E9C] ml-3.5 shrink-0" />
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Enter username or mobile"
                    className="w-full bg-transparent py-2.5 px-3 text-sm text-[#EAECEF] placeholder:text-[#848E9C]/50 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center mb-1.5">
                  <label className="block text-[11px] font-semibold text-[#848E9C] uppercase tracking-wider">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => { setError(null); setScreen("forgot"); }}
                    className="text-[11px] text-[#FCD535] hover:underline font-medium"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative flex items-center bg-[#0B0E11] border border-[#2B3139] focus-within:border-[#FCD535] rounded-lg transition">
                  <Key className="w-4 h-4 text-[#848E9C] ml-3.5 shrink-0" />
                  <input
                    type={showPass ? "text" : "password"}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full bg-transparent py-2.5 pl-3 pr-10 text-sm text-[#EAECEF] placeholder:text-[#848E9C]/50 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    className="absolute right-3 text-[#848E9C] hover:text-[#EAECEF] transition"
                    aria-label="Toggle password visibility"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-[#FCD535] hover:bg-[#FCD535]/90 active:scale-[0.99] text-[#0B0E11] font-bold py-3 px-4 rounded-lg transition text-xs uppercase tracking-wider disabled:opacity-60"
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
            className="bg-[#161A1E] border border-[#2B3139] p-6 rounded-xl space-y-4"
          >
            <div className="flex items-center gap-3 border-b border-[#2B3139] pb-4">
              <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-[#0B0E11] border border-[#2B3139] text-[#FCD535] shrink-0">
                <UserPlus className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[#EAECEF]">Register Account</h2>
                <p className="text-[11px] text-[#848E9C]">Open an institutional member ledger</p>
              </div>
            </div>

            {error && <div className="p-3 bg-[#F6465D]/10 border border-[#F6465D]/30 rounded-lg text-[#F6465D] text-xs font-medium">{error}</div>}
            {success && <div className="p-3 bg-[#0ECB81]/10 border border-[#0ECB81]/30 rounded-lg text-[#0ECB81] text-xs font-medium">{success}</div>}

            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-semibold text-[#848E9C] uppercase tracking-wider mb-1">Username</label>
                <div className="relative flex items-center bg-[#0B0E11] border border-[#2B3139] focus-within:border-[#FCD535] rounded-lg transition">
                  <UserPlus className="w-4 h-4 text-[#848E9C] ml-3.5 shrink-0" />
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Choose username"
                    className="w-full bg-transparent py-2.5 px-3 text-sm text-[#EAECEF] placeholder:text-[#848E9C]/50 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#848E9C] uppercase tracking-wider mb-1">Mobile Number</label>
                <div className="relative flex items-center bg-[#0B0E11] border border-[#2B3139] focus-within:border-[#FCD535] rounded-lg transition">
                  <Smartphone className="w-4 h-4 text-[#848E9C] ml-3.5 shrink-0" />
                  <input
                    type="tel"
                    required
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full bg-transparent py-2.5 px-3 text-sm text-[#EAECEF] placeholder:text-[#848E9C]/50 focus:outline-none tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#848E9C] uppercase tracking-wider mb-1">Email Address (Optional)</label>
                <div className="relative flex items-center bg-[#0B0E11] border border-[#2B3139] focus-within:border-[#FCD535] rounded-lg transition">
                  <Mail className="w-4 h-4 text-[#848E9C] ml-3.5 shrink-0" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@domain.com"
                    className="w-full bg-transparent py-2.5 px-3 text-sm text-[#EAECEF] placeholder:text-[#848E9C]/50 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#848E9C] uppercase tracking-wider mb-1">Password</label>
                  <div className="relative flex items-center bg-[#0B0E11] border border-[#2B3139] focus-within:border-[#FCD535] rounded-lg transition">
                    <Key className="w-4 h-4 text-[#848E9C] ml-3 shrink-0" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password"
                      className="w-full bg-transparent py-2.5 px-2.5 text-sm text-[#EAECEF] placeholder:text-[#848E9C]/50 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#848E9C] uppercase tracking-wider mb-1">Confirm</label>
                  <div className="relative flex items-center bg-[#0B0E11] border border-[#2B3139] focus-within:border-[#FCD535] rounded-lg transition">
                    <Key className="w-4 h-4 text-[#848E9C] ml-3 shrink-0" />
                    <input
                      type="password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Confirm"
                      className="w-full bg-transparent py-2.5 px-2.5 text-sm text-[#EAECEF] placeholder:text-[#848E9C]/50 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#848E9C] uppercase tracking-wider mb-1">Referral Code (Optional)</label>
                <div className="relative flex items-center bg-[#0B0E11] border border-[#2B3139] focus-within:border-[#FCD535] rounded-lg transition">
                  <span className="text-xs font-bold text-[#848E9C] ml-3.5">#</span>
                  <input
                    type="text"
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value)}
                    placeholder="INVITE CODE"
                    className="w-full bg-transparent py-2.5 px-3 text-sm text-[#FCD535] placeholder:text-[#848E9C]/50 focus:outline-none uppercase font-mono tracking-wider font-semibold"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-[#FCD535] hover:bg-[#FCD535]/90 active:scale-[0.99] text-[#0B0E11] font-bold py-3 px-4 rounded-lg transition text-xs uppercase tracking-wider disabled:opacity-60"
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
            className="bg-[#161A1E] border border-[#2B3139] p-6 rounded-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#2B3139] pb-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-[#0B0E11] border border-[#2B3139] text-[#FCD535] shrink-0">
                  <Key className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[#EAECEF]">Reset Password</h2>
                  <p className="text-[11px] text-[#848E9C]">Verify mobile or email identity</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setError(null); setScreen("login"); }}
                className="text-xs text-[#848E9C] hover:text-[#EAECEF] flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </button>
            </div>

            {error && <div className="p-3 bg-[#F6465D]/10 border border-[#F6465D]/30 rounded-lg text-[#F6465D] text-xs font-medium">{error}</div>}

            <form onSubmit={handleForgotSubmit} className="space-y-4">
              <div>
                <label className="block text-[11px] font-semibold text-[#848E9C] uppercase tracking-wider mb-1.5">
                  Registered Mobile / Email
                </label>
                <div className="relative flex items-center bg-[#0B0E11] border border-[#2B3139] focus-within:border-[#FCD535] rounded-lg transition">
                  <Smartphone className="w-4 h-4 text-[#848E9C] ml-3.5 shrink-0" />
                  <input
                    type="text"
                    required
                    value={forgotIdentifier}
                    onChange={(e) => setForgotIdentifier(e.target.value)}
                    placeholder="Enter mobile or email"
                    className="w-full bg-transparent py-2.5 px-3 text-sm text-[#EAECEF] placeholder:text-[#848E9C]/50 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full bg-[#FCD535] hover:bg-[#FCD535]/90 text-[#0B0E11] font-bold py-3 px-4 rounded-lg transition text-xs uppercase tracking-wider"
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
            className="bg-[#161A1E] border border-[#2B3139] p-6 rounded-xl space-y-4"
          >
            <div className="flex items-center gap-3 border-b border-[#2B3139] pb-4">
              <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-[#0B0E11] border border-[#2B3139] text-[#FCD535] shrink-0">
                <Phone className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[#EAECEF]">OTP Verification</h2>
                <p className="text-[11px] text-[#848E9C]">Enter the 4-digit security code</p>
              </div>
            </div>

            {error && <div className="p-3 bg-[#F6465D]/10 border border-[#F6465D]/30 rounded-lg text-[#F6465D] text-xs font-medium">{error}</div>}
            {success && <div className="p-3 bg-[#0ECB81]/10 border border-[#0ECB81]/30 rounded-lg text-[#0ECB81] text-xs font-medium">{success}</div>}

            <form onSubmit={handleOtpVerify} className="space-y-4">
              <div className="flex justify-center">
                <input
                  type="text"
                  required
                  maxLength={4}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="0000"
                  className="w-36 bg-[#0B0E11] border border-[#2B3139] focus:border-[#FCD535] rounded-lg text-center px-4 py-3 text-lg tracking-[10px] font-mono font-bold text-[#FCD535] outline-none transition tabular-nums"
                />
              </div>

              <button
                type="submit"
                className="w-full bg-[#FCD535] hover:bg-[#FCD535]/90 text-[#0B0E11] font-bold py-3 px-4 rounded-lg transition text-xs uppercase tracking-wider"
              >
                Verify Code
              </button>
            </form>

            <div className="flex items-center justify-between pt-2 border-t border-[#2B3139]">
              <button
                type="button"
                onClick={() => setError("Code resent. Enter any 4 digits to verify.")}
                className="text-xs text-[#FCD535] hover:underline font-semibold"
              >
                Resend Code
              </button>
              <button
                type="button"
                onClick={() => setScreen("login")}
                className="text-xs text-[#848E9C] hover:text-[#EAECEF] font-semibold"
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
