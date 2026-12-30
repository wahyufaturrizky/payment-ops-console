import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { format, formatDistanceToNowStrict } from "date-fns";

export const cn = (...v: ClassValue[]) => twMerge(clsx(v));

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 });
export const money = (v: string | number | null | undefined) => (v == null ? "—" : usd.format(Number(v)));
export const compactMoney = (v: string | number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(Number(v));
export const time = (d: string | null | undefined) => (d ? format(new Date(d), "HH:mm:ss") : "—");
export const dateTime = (d: string | null | undefined) => (d ? format(new Date(d), "dd MMM HH:mm:ss") : "—");
export const ago = (d: string) => formatDistanceToNowStrict(new Date(d), { addSuffix: true });
export const newKey = () => `ui-${crypto.randomUUID()}`;
export const today = () => new Date().toISOString().slice(0, 10);
