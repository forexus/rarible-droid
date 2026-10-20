const CACHE: { code: string; name: string }[] | null = null;
let memo: { code: string; name: string }[] | null = CACHE;

const SKIP = new Set(["EU", "EZ", "UN", "XA", "XB", "QO", "ZZ"]);

export function flagSrc(code: string): string {
  if (!/^[A-Za-z]{2}$/.test(code)) return "";
  return `https://flagcdn.com/w80/${code.toLowerCase()}.png`;
}

export function Flag({ code, className = "" }: { code: string; className?: string }) {
  const src = flagSrc(code);
  if (!src) return null;
  return <img src={src} alt="" className={`inline-block h-4 w-6 shrink-0 rounded-sm object-cover ${className}`} />;
}

export function countryList(): { code: string; name: string }[] {
  if (memo) return memo;
  const dn = new Intl.DisplayNames(["en"], { type: "region" });
  const out: { code: string; name: string }[] = [];
  for (let a = 65; a <= 90; a++) {
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a) + String.fromCharCode(b);
      if (SKIP.has(code)) continue;
      let name = "";
      try {
        name = dn.of(code) ?? "";
      } catch {
        continue;
      }
      if (!name || name.toUpperCase() === code) continue;
      if (/\d/.test(name)) continue;
      out.push({ code, name });
    }
  }
  out.sort((x, y) => x.name.localeCompare(y.name));
  memo = out;
  return out;
}

export function countryName(code: string | null): string {
  if (!code) return "—";
  return countryList().find((c) => c.code === code)?.name ?? code;
}
