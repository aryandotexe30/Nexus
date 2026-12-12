"use client";

import { useState } from "react";
import Link from "next/link";
import { 
  Search, 
  ArrowRight, 
  ShieldCheck, 
  FileText, 
  Truck, 
  Clock, 
  Layers, 
  Sparkles, 
  ChevronRight, 
  CheckCircle2, 
  Zap, 
  Scale, 
  TrendingUp, 
  Building2, 
  Send, 
  X,
  Factory,
  BarChart3,
  PhoneCall,
  Download,
  Lock
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

// ============================================================================
// 5 CORE INDUSTRIAL SOURCING CATEGORIES
// ============================================================================
const CORE_CATEGORIES = [
  {
    id: "tapes",
    title: "Technical Tapes & Bonding",
    subtitle: "High-Temp Polyimide, Acrylic Foam VHB & SMT Masking",
    tag: "36+ Line Items",
    image: "/images/products/polyimide-tape.jpg?v=2",
    link: "/products?category=tapes",
    specs: ["Class H (260°C)", "1000µm Solid Acrylic", "ASTM D3330 Tested"],
    featuredItems: [
      { name: "Polyimide SMT Tape", price: "₹145 / roll", spec: "260°C • Silicone PSA" },
      { name: "Acrylic Foam VHB", price: "₹380 / roll", spec: "1000µm Solid Core" },
      { name: "Green Masking Tape", price: "₹190 / roll", spec: "220°C Oven Bake" }
    ]
  },
  {
    id: "resins",
    title: "Raw Resins & Chemical Precursors",
    subtitle: "Silicone PSA Resins, Monomers, Liners & Primers",
    tag: "Bulk Chemical Hub",
    image: "/images/products/industrial-resin.jpg?v=2",
    link: "/products?category=resins",
    specs: ["GE Momentive SR545", "Pure Acrylic Monomers", "Differential Liners"],
    featuredItems: [
      { name: "Silicone PSA Resin", price: "₹110 / kg", spec: "Wholesale Precursor" },
      { name: "Fluorosilicone Release", price: "₹240 / kg", spec: "Clean Peel Coating" },
      { name: "Differential MOPP Liner", price: "₹35 / sq.m", spec: "Red / Clear Film" }
    ]
  },
  {
    id: "electrical",
    title: "Electrical Machinery & Dielectrics",
    subtitle: "Transformer Mica, Nomex Aramid & IS 7809 Vinyl",
    tag: "CPRI & BIS Aligned",
    image: "/images/products/electrical-equipment.jpg?v=2",
    link: "/products?category=electrical",
    specs: ["18 kV/mm Breakdown", "CPRI Tested IS 13357", "UL 510 Flame Rated"],
    featuredItems: [
      { name: "Power Transformer Bushing", price: "Bulk RFQ", spec: "18 kV/mm High Voltage" },
      { name: "Nomex Aramid Dielectric Barrier", price: "₹320 / sq.m", spec: "Class H 180°C Barrier" },
      { name: "MV Switchgear Breaker Assembly", price: "Custom RFQ", spec: "CPRI & BIS Certified" }
    ]
  },
  {
    id: "diecut",
    title: "Precision Die-Cuts & Converted Parts",
    subtitle: "Custom IP68 EPDM Gaskets, Shims & Spacers",
    tag: "±0.1mm Tolerances",
    image: "/images/products/diecut-gaskets.jpg?v=2",
    link: "/products?category=diecut",
    specs: ["Rotary & Laser Cut", "Watertight IP67/IP68", "Kiss-Cut Rolls"],
    featuredItems: [
      { name: "Custom EPDM Gaskets", price: "Custom RFQ", spec: "Watertight Device Seal" },
      { name: "Poron Foam Spacers", price: "Custom RFQ", spec: "Microcellular Shock Absorb" },
      { name: "Multi-Layer Foil Shims", price: "Custom RFQ", spec: "Pick-and-Place Format" }
    ]
  },
  {
    id: "thermal",
    title: "Thermal Interface (TIM) & EMI",
    subtitle: "Silicone Gap Pads, Synthetic Graphite & Copper Foil",
    tag: "EV Battery Grade",
    image: "/images/products/thermal-pad.jpg?v=2",
    link: "/products?category=thermal",
    specs: ["3.2 - 6.0 W/m-K TIM", "85 dB EMI Attenuation", "UL 94 V-0 Certified"],
    featuredItems: [
      { name: "Silicone Gap Pad (6.0 W/m-K)", price: "₹1,450 / sheet", spec: "UL 94 V-0 • High K" },
      { name: "Copper Foil EMI Shield", price: "₹280 / roll", spec: "Conductive Acrylic PSA" },
      { name: "Synthetic Graphite Spreader", price: "₹590 / sheet", spec: "1500 W/m-K In-Plane" }
    ]
  }
];

// ============================================================================
// LIVE COMMODITY SPREAD & BENCHMARK INDEX
// ============================================================================
const COMMODITY_INDEX = [
  { item: "Silicone PSA Resin SR545", rate: "₹110 / kg", change: "+0.8%", benchmark: "Momentive Grade" },
  { item: "Polyimide Film 50µm", rate: "₹155 / roll", change: "Stable", benchmark: "Class H (260°C)" },
  { item: "Acrylic Foam Solid Core", rate: "₹380 / roll", change: "-1.2%", benchmark: "VHB 1.0mm Equivalent" },
  { item: "Mica Glass Cloth 18 kV", rate: "₹540 / roll", change: "+1.5%", benchmark: "CPRI Tested" },
  { item: "Copper Foil 35µm Conductive", rate: "₹280 / roll", change: "+0.4%", benchmark: "MIL-STD-285" },
  { item: "FR PVC Vinyl Electrical", rate: "₹38 / roll", change: "Stable", benchmark: "BIS IS 7809" }
];

export default function HomePage() {
  const [heroSearch, setHeroSearch] = useState("");
  const [isRfqModalOpen, setIsRfqModalOpen] = useState(false);
  const [rfqMaterial, setRfqMaterial] = useState("");
  const [rfqQuantity, setRfqQuantity] = useState("5,000 Units / Rolls");
  const [rfqPincode, setRfqPincode] = useState("411018 (Pune MIDC)");
  const [rfqCompany, setRfqCompany] = useState("");
  const [rfqContact, setRfqContact] = useState("");
  const [rfqSubmitted, setRfqSubmitted] = useState(false);

  const handleHeroSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (heroSearch.trim()) {
      window.location.href = `/products?search=${encodeURIComponent(heroSearch.trim())}`;
    }
  };

  const openRfq = (m: string) => { setRfqMaterial(m); setIsRfqModalOpen(true); };
  return (
    <div className="min-h-screen bg-[#FAFAF9] text-slate-900 selection:bg-[#0B4FDF] selection:text-white">
      {/* NAV */}
      <header className="sticky top-0 z-40 border-b border-slate-900/5 bg-[#FAFAF9]/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-6 px-5 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-slate-900 text-lg font-black text-white">T</span>
            <span className="text-lg font-black tracking-tight">Taras<span className="text-[#0B4FDF]">AI</span></span>
          </Link>
          <nav className="hidden items-center gap-7 text-[13px] font-semibold text-slate-600 lg:flex">
            <Link href="/products" className="hover:text-slate-900">Catalog</Link>
            <a href="#categories" className="hover:text-slate-900">Categories</a>
            <Link href="/tri-flow" className="hover:text-slate-900">TriFlow credit</Link>
            <a href="#how-it-works" className="hover:text-slate-900">How it works</a>
            <a href="#quality" className="hover:text-slate-900">Quality</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className="hidden rounded-full px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-900/5 sm:inline-flex">Sign in</Link>
            <button onClick={() => openRfq("General Technical Sourcing")} className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-slate-900 px-5 py-2.5 text-[13px] font-bold text-white transition hover:bg-[#0B4FDF]">
              Get a quote <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* HERO */}
      <section className="relative overflow-hidden px-5 pb-20 pt-16 lg:px-8 lg:pt-24">
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_75%_0%,rgba(11,79,223,0.12),transparent),radial-gradient(40%_40%_at_0%_30%,rgba(255,85,0,0.08),transparent)]" />
        <div className="mx-auto grid max-w-7xl items-center gap-14 lg:grid-cols-[1.15fr_1fr]">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-slate-900/10 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 shadow-sm">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> 1,084+ verified plants · ASTM &amp; CPRI tested
            </span>
            <h1 className="mt-6 text-5xl font-black leading-[1.02] tracking-[-0.03em] sm:text-6xl lg:text-7xl">
              Industrial materials, <span className="text-[#0B4FDF]">straight from the plant.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-600">
              Tapes, resins, dielectrics, die-cuts and thermal parts. Verified specs, binding quotes in two hours, and up to 90 days of credit.
            </p>
            <form onSubmit={handleHeroSearch} className="mt-9 flex max-w-xl items-center gap-2 rounded-full border border-slate-900/10 bg-white p-2 shadow-[0_8px_30px_rgba(15,23,42,0.08)]">
              <Search className="ml-3 h-5 w-5 shrink-0 text-slate-400" />
              <input value={heroSearch} onChange={(e) => setHeroSearch(e.target.value)} placeholder="Search Kapton, VHB 4910, silicone resin…" className="min-w-0 flex-1 bg-transparent px-1 py-2.5 text-[15px] outline-none placeholder:text-slate-400" />
              <button type="submit" className="cursor-pointer rounded-full bg-[#0B4FDF] px-6 py-3 text-sm font-bold text-white transition hover:bg-blue-700">Search</button>
            </form>
            <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold text-slate-500">
              {[["Polyimide Kapton","kapton"],["Acrylic Foam VHB","vhb"],["Silicone PSA Resin","resin"],["Copper Foil EMI","copper"],["Die-Cut Gaskets","die-cut"]].map(([l,q]) => (
                <Link key={q} href={`/products?search=${q}`} className="rounded-full border border-slate-900/10 bg-white px-3 py-1.5 transition hover:border-[#0B4FDF] hover:text-[#0B4FDF]">{l}</Link>
              ))}
            </div>
          </div>
          <div className="relative">
            <div className="grid grid-cols-2 gap-4">
              {CORE_CATEGORIES.slice(0, 4).map((c, i) => (
                <Link key={c.id} href={c.link} className={`group relative block overflow-hidden rounded-3xl bg-slate-200 ${i % 2 ? "mt-8" : ""}`} style={{ aspectRatio: "3/4" }}>
                  <img src={c.image} alt={c.title} className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105" />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/10 to-transparent" />
                  <span className="absolute bottom-4 left-4 right-4 text-sm font-bold leading-tight text-white">{c.title.split(" & ")[0]}</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* RATE STRIP */}
      <section className="border-y border-slate-900/5 bg-white">
        <div className="mx-auto max-w-7xl px-5 py-6 lg:px-8">
          <div className="mb-4 flex items-center justify-between text-xs font-bold">
            <span className="flex items-center gap-2 text-slate-900"><BarChart3 className="h-4 w-4 text-[#0B4FDF]" /> Benchmark rates</span>
            <span className="font-mono text-slate-400">indicative · updated daily</span>
          </div>
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-slate-900/5 sm:grid-cols-3 lg:grid-cols-6">
            {COMMODITY_INDEX.map((it, i) => (
              <div key={i} className="bg-white p-4">
                <div className="line-clamp-1 text-xs font-semibold text-slate-500">{it.item}</div>
                <div className="mt-1 font-mono text-lg font-black tracking-tight">{it.rate}</div>
                <div className={`mt-0.5 text-xs font-bold ${it.change.startsWith("-") ? "text-rose-600" : it.change === "Stable" ? "text-slate-400" : "text-emerald-600"}`}>{it.change}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CATEGORIES */}
      <section id="categories" className="px-5 py-24 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mb-12 flex flex-wrap items-end justify-between gap-4">
            <h2 className="max-w-xl text-4xl font-black tracking-[-0.02em] sm:text-5xl">Five lines, one buying desk.</h2>
            <Link href="/products" className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0B4FDF] hover:underline">Browse the full catalog <ArrowRight className="h-4 w-4" /></Link>
          </div>
          <div className="grid gap-5 md:grid-cols-6">
            {CORE_CATEGORIES.map((c, i) => (
              <div key={c.id} className={`group overflow-hidden rounded-3xl border border-slate-900/5 bg-white shadow-sm transition hover:shadow-xl ${i < 2 ? "md:col-span-3" : "md:col-span-2"}`}>
                <Link href={c.link} className="relative block h-56 overflow-hidden bg-slate-100">
                  <img src={c.image} alt={c.title} className="h-full w-full object-cover transition duration-700 group-hover:scale-105" />
                  <span className="absolute left-4 top-4 rounded-full bg-white/90 px-3 py-1 text-[11px] font-bold backdrop-blur">{c.tag}</span>
                </Link>
                <div className="p-6">
                  <h3 className="text-xl font-extrabold leading-tight tracking-tight">{c.title}</h3>
                  <p className="mt-1.5 text-sm text-slate-500">{c.subtitle}</p>
                  <ul className="mt-5 divide-y divide-slate-900/5 text-sm">
                    {c.featuredItems.map((f) => (
                      <li key={f.name} className="flex items-center justify-between gap-3 py-2.5">
                        <span className="min-w-0"><span className="block truncate font-semibold">{f.name}</span><span className="block truncate text-xs text-slate-400">{f.spec}</span></span>
                        <span className="shrink-0 font-mono text-xs font-bold text-slate-700">{f.price}</span>
                      </li>
                    ))}
                  </ul>
                  <button onClick={() => openRfq(c.title)} className="mt-4 w-full cursor-pointer rounded-full border border-slate-900/10 py-2.5 text-sm font-bold transition hover:border-slate-900 hover:bg-slate-900 hover:text-white">Request a quote</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section id="how-it-works" className="bg-slate-950 px-5 py-24 text-white lg:px-8">
        <div className="mx-auto max-w-7xl">
          <span className="font-mono text-xs font-bold uppercase tracking-widest text-blue-400">The TriFlow engine</span>
          <h2 className="mt-3 max-w-2xl text-4xl font-black tracking-[-0.02em] sm:text-5xl">Direct from the plant, with no working-capital friction.</h2>
          <div className="mt-14 grid gap-px overflow-hidden rounded-3xl bg-white/10 md:grid-cols-4">
            {[
              { n: "01", t: "Lock the requirement", d: "Send exact parameters: peel adhesion, shear, dielectric strength, caliper. Our engineers verify them against ASTM and CPRI criteria.", I: FileText },
              { n: "02", t: "Allocate the plant", d: "Precursor resin goes to vetted MSME converters under GST job-work, so there is no upfront capital lockup.", I: Factory },
              { n: "03", t: "Audit every lot", d: "Slit rolls are lab-tested with micrometer calipers and 180° peel tests, with a certificate per lot.", I: ShieldCheck },
              { n: "04", t: "Deliver on credit", d: "Shipped to your dock in neutral packaging with weighbridge slips and Net 60–90 day financing.", I: Truck },
            ].map((s) => (
              <div key={s.n} className="bg-slate-950 p-8 transition hover:bg-slate-900">
                <div className="flex items-center justify-between"><s.I className="h-6 w-6 text-blue-400" /><span className="font-mono text-sm text-white/30">{s.n}</span></div>
                <h3 className="mt-10 text-lg font-bold">{s.t}</h3>
                <p className="mt-2 text-sm leading-relaxed text-white/60">{s.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* QUALITY */}
      <section id="quality" className="px-5 py-20 lg:px-8">
        <div className="mx-auto grid max-w-7xl items-center gap-10 rounded-[2rem] border border-slate-900/5 bg-white p-10 shadow-sm md:grid-cols-[1.2fr_1fr] lg:p-14">
          <div>
            <span className="inline-flex items-center gap-2 text-xs font-bold text-emerald-600"><ShieldCheck className="h-4 w-4" /> ASTM D3330 · CPRI · BIS IS 7809</span>
            <h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">Every lot arrives with a test certificate.</h2>
            <p className="mt-3 max-w-lg text-slate-600">Independent lab reports for peel adhesion, thickness, dielectric breakdown and temperature class, attached to your order before it ships.</p>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            {[["2 hrs","Binding quote"],["90 days","Credit terms"],["±0.1 mm","Die-cut tolerance"],["18 kV/mm","Dielectric grade"]].map(([a,b]) => (
              <div key={b} className="rounded-2xl bg-[#FAFAF9] p-5"><div className="font-mono text-2xl font-black tracking-tight">{a}</div><div className="mt-1 text-xs font-semibold text-slate-500">{b}</div></div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="px-5 pb-24 lg:px-8">
        <div className="mx-auto max-w-7xl rounded-[2rem] bg-[#0B4FDF] px-8 py-16 text-center text-white lg:py-20">
          <h2 className="mx-auto max-w-2xl text-4xl font-black tracking-[-0.02em] sm:text-5xl">Send your bill of materials. Get a binding quote in two hours.</h2>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <button onClick={() => openRfq("General Enterprise RFQ")} className="cursor-pointer rounded-full bg-white px-8 py-3.5 text-sm font-extrabold text-slate-900 transition hover:bg-slate-100">Request a quotation</button>
            <Link href="/products" className="rounded-full border border-white/30 px-8 py-3.5 text-sm font-bold transition hover:bg-white/10">Browse the catalog</Link>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="border-t border-slate-900/5 px-5 py-12 text-sm text-slate-500 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-wrap justify-between gap-10">
          <div className="max-w-xs"><div className="flex items-center gap-2 font-black text-slate-900"><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-sm text-white">T</span>TarasAI</div><p className="mt-3">Industrial commerce and sourcing for India&apos;s manufacturers.</p></div>
          <div className="flex flex-wrap gap-14">
            <div className="space-y-2"><div className="text-xs font-bold uppercase tracking-wider text-slate-900">Catalog</div>
              {[["Technical tapes","tapes"],["Silicone resins","resins"],["Dielectrics","electrical"],["Die-cuts","diecut"],["Thermal","thermal"]].map(([l,c]) => <Link key={c} href={`/products?category=${c}`} className="block hover:text-[#0B4FDF]">{l}</Link>)}</div>
            <div className="space-y-2"><div className="text-xs font-bold uppercase tracking-wider text-slate-900">Company</div>
              <Link href="/tri-flow" className="block hover:text-[#0B4FDF]">TriFlow financing</Link><Link href="/terms-of-service" className="block hover:text-[#0B4FDF]">Terms of service</Link><Link href="/privacy-policy" className="block hover:text-[#0B4FDF]">Privacy policy</Link></div>
          </div>
        </div>
      </footer>

      {/* 8. INSTANT RFQ POPUP MODAL */}
      <AnimatePresence>
        {isRfqModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-5 relative max-h-[90vh] overflow-y-auto"
            >
              <button
                onClick={() => { setIsRfqModalOpen(false); setRfqSubmitted(false); }}
                className="absolute top-4 right-4 p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>

              <div>
                <span className="text-xs font-mono font-bold text-[#0B4FDF] uppercase tracking-wider">
                  Direct Factory Procurement RFQ
                </span>
                <h3 className="text-lg font-black text-slate-900 mt-0.5">
                  Request Binding Sourcing Quotation
                </h3>
              </div>

              {rfqSubmitted ? (
                <div className="p-6 text-center space-y-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                  <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                  <h4 className="text-sm font-bold text-slate-900">RFQ Successfully Logged</h4>
                  <p className="text-xs text-slate-600 leading-relaxed font-sans">
                    Your request for <strong>{rfqMaterial}</strong> ({rfqQuantity}) has been transmitted to our materials desk. A binding quotation with verified test certificates will be sent within 2 hours.
                  </p>
                  <button
                    onClick={() => { setIsRfqModalOpen(false); setRfqSubmitted(false); }}
                    className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-xs font-bold rounded-lg text-white"
                  >
                    Close
                  </button>
                </div>
              ) : (
                <form 
                  onSubmit={(e) => {
                    e.preventDefault();
                    setRfqSubmitted(true);
                  }}
                  className="space-y-4 text-xs"
                >
                  <div className="space-y-1">
                    <label className="text-slate-700 font-bold">Material / Specification Required</label>
                    <input 
                      type="text" 
                      value={rfqMaterial}
                      onChange={(e) => setRfqMaterial(e.target.value)}
                      className="w-full p-2.5 rounded-lg border border-slate-300 bg-white text-xs focus:ring-1 focus:ring-[#0B4FDF] outline-none"
                      placeholder="e.g. Polyimide SMT Tape 50µm, VHB Foam 1mm, Silicone Resin"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-slate-700 font-bold">Estimated Quantity / Batch</label>
                      <input 
                        type="text" 
                        value={rfqQuantity}
                        onChange={(e) => setRfqQuantity(e.target.value)}
                        className="w-full p-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs focus:ring-1 focus:ring-[#0B4FDF] outline-none"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-slate-700 font-bold">Delivery Plant Pincode</label>
                      <input 
                        type="text" 
                        value={rfqPincode}
                        onChange={(e) => setRfqPincode(e.target.value)}
                        className="w-full p-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs focus:ring-1 focus:ring-[#0B4FDF] outline-none"
                        required
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-slate-700 font-bold">Company / Buyer Entity</label>
                      <input 
                        type="text" 
                        value={rfqCompany}
                        onChange={(e) => setRfqCompany(e.target.value)}
                        className="w-full p-2.5 rounded-lg border border-slate-300 bg-white text-xs focus:ring-1 focus:ring-[#0B4FDF] outline-none"
                        placeholder="e.g. Tata Motors / Foxconn / MSME"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-slate-700 font-bold">Contact Phone / Email</label>
                      <input 
                        type="text" 
                        value={rfqContact}
                        onChange={(e) => setRfqContact(e.target.value)}
                        className="w-full p-2.5 rounded-lg border border-slate-300 bg-white text-xs focus:ring-1 focus:ring-[#0B4FDF] outline-none"
                        placeholder="+91 98765 43210 or email"
                        required
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full py-3 rounded-xl bg-[#0B4FDF] hover:bg-blue-700 text-white font-bold text-xs uppercase tracking-wider transition-colors shadow-md flex items-center justify-center gap-2 cursor-pointer mt-2"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Submit Binding RFQ Inquiry</span>
                  </button>

                  <p className="text-[10px] text-slate-500 text-center">
                    Direct factory offtake. 100% Tax Compliant with GST e-Way bill and ASTM lab reports.
                  </p>
                </form>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}
