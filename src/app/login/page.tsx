"use client";

import { useState, useEffect } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { User, KeyRound, ArrowRight, ShieldCheck, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { motion } from "framer-motion";

export default function Login() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const registered = searchParams.get("registered");
  const callbackUrl = searchParams.get("callbackUrl") || "/dashboard";
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [formData, setFormData] = useState({
    email: "",
    password: "",
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const res = await signIn("credentials", {
        redirect: false,
        email: formData.email,
        password: formData.password,
      });

      if (res?.error) {
        throw new Error(res.error);
      }

      router.push(callbackUrl);
      router.refresh();
    } catch (err: any) {
      setError("Invalid email or password");
    } finally {
      setLoading(false);
    }
  };

  const inp = "w-full rounded-2xl border border-slate-900/10 bg-[#FAFAF9] py-3.5 pl-12 pr-4 text-[15px] outline-none transition placeholder:text-slate-400 focus:border-[#0B4FDF] focus:bg-white focus:ring-4 focus:ring-[#0B4FDF]/10";
  return (
    <div className="grid min-h-screen bg-[#FAFAF9] lg:grid-cols-[1fr_1.1fr]">
      <div className="relative hidden overflow-hidden bg-slate-950 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <img src="/images/products/polyimide-tape.jpg?v=2" alt="" className="absolute inset-0 h-full w-full object-cover opacity-30" />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/60 to-slate-950/30" />
        <Link href="/" className="relative flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-white text-lg font-black text-slate-900">T</span>
          <span className="text-lg font-black tracking-tight">Taras<span className="text-blue-400">AI</span></span>
        </Link>
        <div className="relative max-w-md">
          <h2 className="text-4xl font-black leading-tight tracking-[-0.02em]">Industrial materials, straight from the plant.</h2>
          <p className="mt-4 text-white/60">Verified specs, binding quotes in two hours and up to 90 days of credit.</p>
        </div>
      </div>
      <div className="flex items-center justify-center p-6">
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-sm">
          <Link href="/" className="mb-10 flex items-center gap-2.5 lg:hidden">
            <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-slate-900 text-lg font-black text-white">T</span>
            <span className="text-lg font-black tracking-tight">Taras<span className="text-[#0B4FDF]">AI</span></span>
          </Link>
          <h1 className="text-4xl font-black tracking-[-0.02em]">Welcome back</h1>
          <p className="mt-2 text-slate-500">Sign in to your TarasAI account.</p>

          {registered && (
            <div className="mt-6 flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <p className="text-sm font-semibold text-emerald-700">Account created. You can now sign in.</p>
            </div>
          )}
          {error && (
            <div className="mt-6 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-red-500" />
              <p className="text-sm font-semibold text-red-600">{error}</p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-8 space-y-5">
            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">Work email</label>
              <div className="relative">
                <User className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                <input type="email" required value={formData.email} onChange={e => setFormData({ ...formData, email: e.target.value })} className={inp} placeholder="you@company.com" />
              </div>
            </div>
            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">Password</label>
              <div className="relative">
                <KeyRound className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                <input type="password" required value={formData.password} onChange={e => setFormData({ ...formData, password: e.target.value })} className={inp} placeholder="••••••••" />
              </div>
            </div>
            <button type="submit" disabled={loading} className="group flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-slate-900 py-3.5 text-sm font-bold text-white transition hover:bg-[#0B4FDF] disabled:opacity-60">
              {loading ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" /> : <>Sign in <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></>}
            </button>
          </form>

          <div className="mt-8 space-y-2 border-t border-slate-900/5 pt-6 text-sm text-slate-500">
            <p>New here? <Link href="/signup" className="font-bold text-[#0B4FDF] hover:underline">Sign up as a buyer</Link></p>
            <p>Manufacturer or converter? <Link href="/signup?role=seller" className="font-bold text-emerald-600 hover:underline">Sign up as a seller</Link></p>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
