const jakartaPartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function getJakartaDateKey(date: Date = new Date()): string {
  const parts = jakartaPartsFormatter.formatToParts(date);
  const year = parts.find((p) => p.type === "year")!.value.slice(-2);
  const month = parts.find((p) => p.type === "month")!.value;
  const day = parts.find((p) => p.type === "day")!.value;
  return `${year}${month}${day}`;
}

export function formatReceiptNumber(dateKey: string, seq: number): string {
  return `WRG-${dateKey}-${String(seq).padStart(3, "0")}`;
}

export function getJakartaDayRange(dateStr?: string): { start: Date; end: Date; dateStr: string } {
  const target =
    dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
      ? dateStr
      : jakartaPartsFormatter.format(new Date());
  const start = new Date(`${target}T00:00:00.000+07:00`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end, dateStr: target };
}
