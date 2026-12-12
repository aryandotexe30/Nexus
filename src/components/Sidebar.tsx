"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import { 
  LayoutDashboard, 
  Search, 
  Settings, 
  LogOut, 
  ShieldCheck,
  Building2,
  Store,
  TrendingUp,
  Landmark,
  Menu,
  X,
  Lock,
  Headset,
  Database,
  AlertTriangle,
  Repeat,
  Layers,
  Bot
} from "lucide-react";
import { motion } from "framer-motion";

interface ClientModuleFlag {
  id: string;
  name: string;
  path: string;
  access: 'ALL' | 'ADMIN_ONLY' | 'MAINTENANCE';
  isSidebarVisible: boolean;
  requiredPlan?: string[];
  maintenanceMessage?: string;
}

export default function Sidebar() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const [isOpen, setIsOpen] = useState(false);
  const [moduleFlags, setModuleFlags] = useState<Record<string, ClientModuleFlag>>({});

  // Close sidebar on route change for mobile
  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  // Fetch active module flags
  useEffect(() => {
    let isMounted = true;
    const loadFlags = async () => {
      try {
        const res = await fetch("/api/features");
        const data = await res.json();
        if (isMounted && data.success && Array.isArray(data.modules)) {
          const map: Record<string, ClientModuleFlag> = {};
          for (const m of data.modules) {
            map[m.id] = m;
          }
          setModuleFlags(map);
        }
      } catch (err) {
        console.warn("[Sidebar] Features load notice:", err);
      }
    };

    loadFlags();
    const interval = setInterval(loadFlags, 15000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  if (!session) return null;

  const isAdmin = (session.user as any)?.role === "ADMIN";
  const userPlan = (session.user as any)?.plan || "FREE";
  const companyName = (session.user as any)?.companyName || "My Company";

  const allRoutes = [
    { id: "hub", name: "Hub", path: "/dashboard", icon: LayoutDashboard },
    { id: "erp", name: "ERP", path: "/dashboard/erp", icon: Building2 },
    { id: "po_automation", name: "PO Automation", path: "/dashboard/po-automation", icon: Bot },
    { id: "finder", name: "Finder", path: "/agent", icon: Search },
    { id: "marketplace", name: "Marketplace", path: "/dashboard/marketplace", icon: Store },
    { id: "catalog", name: "Industrial Catalog", path: "/catalog", icon: Layers },
    { id: "tri_flow", name: "TriFlow & Sentinel", path: "/tri-flow", icon: Repeat },
    { id: "business_plan", name: "Business Plan", path: "/dashboard/business-plan", icon: TrendingUp, requiredPlan: ["ENTERPRISE"] },
    { id: "equity_funding", name: "Equity & IPO", path: "/dashboard/equity-funding", icon: Landmark, requiredPlan: ["ENTERPRISE"] },
    { id: "settings", name: "Settings", path: "/dashboard/settings", icon: Settings },
  ];

  if (isAdmin) {
    allRoutes.push({ id: "products", name: "Products Master", path: "/products", icon: Database });
    allRoutes.push({ id: "admin_console", name: "Admin Console", path: "/admin", icon: ShieldCheck });
    allRoutes.push({ id: "customer_care", name: "Customer Care", path: "/admin/support", icon: Headset });
  }

  // Filter routes based on feature flags & admin access
  const visibleRoutes = allRoutes.filter((route) => {
    const flag = moduleFlags[route.id];

    // Default Products Master to Admin-Only if flags not loaded yet
    if (route.id === "products" && !isAdmin) {
      if (!flag || flag.access === "ADMIN_ONLY") return false;
    }

    if (!flag) return true;

    // If module is explicitly hidden from sidebar
    if (!flag.isSidebarVisible && !isAdmin) return false;

    // If module is restricted to Admin Only
    if (flag.access === "ADMIN_ONLY" && !isAdmin) return false;

    // If module is under Maintenance
    if (flag.access === "MAINTENANCE" && !isAdmin) return false;

    return true;
  });

  return (
    <>
      <button 
        onClick={() => setIsOpen(!isOpen)}
        className="md:hidden fixed top-4 left-4 z-[60] p-2 bg-white dark:bg-slate-900 rounded-xl shadow-md border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-50"
      >
        {isOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
      </button>

      {isOpen && (
        <div 
          onClick={() => setIsOpen(false)}
          className="md:hidden fixed inset-0 bg-slate-900/50  z-[45]"
        />
      )}

      <div className={`w-72 h-[calc(100vh-32px)] m-4 rounded-[2rem] bg-white/70 dark:bg-slate-900/70  border border-white/50 dark:border-slate-700/50 flex flex-col fixed left-0 top-0 shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-none z-50 overflow-hidden transform transition-transform duration-300 md:translate-x-0 ${isOpen ? "translate-x-0" : "-translate-x-[120%]"}`}>
        <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500/10 rounded-full  -translate-y-1/2 translate-x-1/2"></div>
      
      <div className="p-8 pb-4 relative z-10">
        <h1 className="text-2xl font-extrabold bg-clip-text text-transparent bg-gradient-to-br from-slate-900 to-slate-600 dark:from-white dark:to-slate-400 tracking-tight flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-blue-500/20 border border-white/20">
            <Building2 className="w-5 h-5" />
          </div>
          TarasAI
        </h1>
        <div className="mt-6 px-4 py-3 bg-white/50 dark:bg-slate-800/50 rounded-2xl border border-white/60 dark:border-slate-700/50  shadow-sm">
          <p className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase tracking-widest mb-0.5">Workspace</p>
          <p className="text-sm text-slate-800 dark:text-slate-200 font-bold truncate">{companyName}</p>
        </div>
      </div>

      <div className="flex-1 py-4 px-5 space-y-1.5 relative z-10 overflow-y-auto scrollbar-hide">
        {visibleRoutes.map((route) => {
          const isActive = pathname === route.path;
          const flag = moduleFlags[route.id];
          const isLocked = !isAdmin && route.requiredPlan && !route.requiredPlan.includes(userPlan);
          const isAdminOnlyBadge = isAdmin && (flag?.access === 'ADMIN_ONLY' || route.id === 'products');
          const isMaintenanceBadge = isAdmin && flag?.access === 'MAINTENANCE';

          return (
            <Link key={route.path} href={isLocked ? "/pricing" : route.path}>
              <div className={`flex items-center gap-3.5 px-4 py-3 rounded-2xl transition-all duration-300 group relative ${isActive ? 'text-slate-900 dark:text-white font-semibold' : 'text-slate-500 dark:text-slate-400 font-medium hover:text-slate-900 dark:hover:text-slate-200'} ${isLocked ? 'opacity-50' : ''}`}>
                {isActive && !isLocked && (
                  <motion.div 
                    layoutId="sidebar-active"
                    className="absolute inset-0 bg-white/80 dark:bg-slate-800/80 border border-white dark:border-slate-700 shadow-sm rounded-2xl "
                    transition={{ type: "spring", stiffness: 400, damping: 30 }}
                  />
                )}
                <div className={`absolute inset-0 bg-white/40 dark:bg-slate-800/40 rounded-2xl opacity-0 transition-opacity duration-300 ${(isActive && !isLocked) ? 'hidden' : 'group-hover:opacity-100'} ${isLocked ? 'hidden' : 'block'}`}></div>
                <route.icon className={`w-5 h-5 relative z-10 ${isActive && !isLocked ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 group-hover:text-blue-500 transition-colors'}`} />
                <span className={`relative z-10 flex-1 text-sm tracking-tight`}>{route.name}</span>
                
                {/* Admin Status Indicators */}
                {isAdminOnlyBadge && (
                  <span className="relative z-10 text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                    Admin
                  </span>
                )}
                {isMaintenanceBadge && (
                  <span className="relative z-10 text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 flex items-center gap-0.5">
                    <AlertTriangle className="w-2.5 h-2.5" /> Maint
                  </span>
                )}
                {isLocked && <Lock className="w-4 h-4 text-slate-300 relative z-10" />}
              </div>
            </Link>
          );
        })}
      </div>

      <div className="p-4 border-t border-slate-200/50 dark:border-slate-800/50 relative z-10">
        <button 
          onClick={() => signOut()}
          className="flex items-center gap-3 px-4 py-3 w-full rounded-2xl text-slate-500 dark:text-slate-400 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-all font-bold group"
        >
          <LogOut className="w-5 h-5 group-hover:scale-110 transition-transform" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
    </>
  );
}

