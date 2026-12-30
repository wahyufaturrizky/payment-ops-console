import { NavLink, Outlet, useNavigation } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { LayoutDashboard, ListOrdered, Send, Scale, CreditCard, Atom, UserRound } from "lucide-react";
import { api } from "~/lib/api";
import { useLiveUpdates } from "~/lib/live";
import { useUser } from "~/lib/user";
import { cn } from "~/lib/utils";
import { Select } from "~/components/ui";

const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/payments/new", label: "New payment", icon: Send },
  { to: "/payments", label: "Payments", icon: ListOrdered, end: true },
  { to: "/recon", label: "Reconciliation", icon: Scale },
  { to: "/atm", label: "ATM switch", icon: CreditCard },
];
const USERS = ["ops.maker", "ops.checker", "ops.lead"];

export default function AppLayout() {
  const live = useLiveUpdates();
  const nav = useNavigation();
  const { user, setUser } = useUser();
  const health = useQuery({ queryKey: ["health"], queryFn: api.health, refetchInterval: 15000, retry: false });
  const summary = useQuery({ queryKey: ["summary"], queryFn: api.summary });
  const unknown = summary.data?.payments.byStatus.UNKNOWN ?? 0;
  const openBreaks = summary.data?.recon.openBreaks ?? 0;
  const suspect = summary.data?.atm.SUSPECT ?? 0;
  const counts: Record<string, number> = { "/payments": unknown, "/recon": openBreaks, "/atm": suspect };

  return (
    <div className="flex min-h-full">
      <aside className="border-line bg-space-950/70 sticky top-0 flex h-screen w-64 shrink-0 flex-col border-r backdrop-blur-xl">
        <div className="flex items-center gap-3 px-5 py-5">
          <div className="relative grid size-10 place-items-center rounded-xl bg-gradient-to-br from-cyan via-violet to-magenta shadow-[0_0_30px_-6px_var(--color-violet)]">
            <Atom className="text-space-950 size-6" />
          </div>
          <div>
            <div className="font-bold tracking-tight">Payment Ops</div>
            <div className="text-dim font-mono text-[10px] tracking-[0.2em] uppercase">Console · POC</div>
          </div>
        </div>
        <nav className="flex flex-col gap-1 px-3 py-2">
          {NAV.map(({ to, label, icon: I, end }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) => cn("group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition",
                isActive ? "bg-space-800 text-ink glow-ring" : "text-muted hover:bg-space-850 hover:text-ink")}>
              <I className="size-4.5" />
              <span className="flex-1">{label}</span>
              {!!counts[to] && <span className="bg-warn/15 text-warn rounded-full px-2 text-xs font-bold">{counts[to]}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto space-y-3 p-4">
          <div className="border-line bg-space-900/70 rounded-xl border p-3">
            <div className="text-dim mb-2 flex items-center gap-2 text-[11px] font-semibold tracking-wider uppercase"><UserRound className="size-3.5" /> Acting as</div>
            <Select value={user} onChange={(e) => setUser(e.target.value)} className="h-9">
              {USERS.map((u) => <option key={u}>{u}</option>)}
            </Select>
            <div className="text-dim mt-2 text-[11px] leading-snug">Switch user to act as maker vs checker (four-eyes).</div>
          </div>
          <div className="text-muted flex items-center justify-between px-1 font-mono text-[11px]">
            <span className="flex items-center gap-1.5"><span className={cn("size-2 rounded-full", health.data?.status === "UP" ? "bg-ok shadow-[0_0_8px_var(--color-ok)]" : "bg-bad")} /> API {health.data?.status ?? "DOWN"}</span>
            <span className="flex items-center gap-1.5"><span className={cn("size-2 rounded-full", live ? "bg-cyan pulse-dot" : "bg-dim")} /> {live ? "LIVE" : "OFFLINE"}</span>
          </div>
        </div>
      </aside>
      <main className="relative min-w-0 flex-1">
        {nav.state === "loading" && <div className="fixed top-0 right-0 left-64 z-40 h-0.5 animate-pulse bg-gradient-to-r from-cyan via-violet to-magenta" />}
        <div className="mx-auto max-w-[1400px] px-8 py-8"><Outlet /></div>
      </main>
    </div>
  );
}
